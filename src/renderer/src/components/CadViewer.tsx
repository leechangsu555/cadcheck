import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import type { GapIssue } from '@core/check/gap'
import type { Issue } from '@core/check/types'
import type { Drawing, Segment } from '@core/model/types'
import { fmt } from '@core/check/export'
import { segmentAt } from '@core/model/geometry'
import { drawScene, GAP_RING_BELOW_PX, GAP_RING_RADIUS_PX } from '../canvas/draw'
import { distanceToLine, hitTestGap, hitTestSegment, type Scene } from '../canvas/scene'
import { OVERLAY, type CanvasTheme } from '../canvas/theme'
import { Viewport } from '../canvas/viewport'

export interface CadViewerHandle {
  /** 전체 보기 (Zoom Extents) */
  fitAll(): void
  /** 오류 선분이 화면 가운데 오도록 확대 */
  zoomToIssue(issue: Issue): void
  zoomToGap(gap: GapIssue): void
}

interface Props {
  ref?: Ref<CadViewerHandle>
  drawing: Drawing
  scene: Scene
  /** 바뀌면 전체 보기 */
  fitKey: number
  hidden: ReadonlySet<string>
  checked: ReadonlySet<string>
  dimUnchecked: boolean
  theme: CanvasTheme
  issues: readonly Issue[]
  doneIds: ReadonlySet<number>
  selectedIssue: Issue | null
  gaps: readonly GapIssue[]
  doneKeys: ReadonlySet<string>
  selectedGap: GapIssue | null
  selectedSegment: Segment | null
  onPickSegment: (segment: Segment | null) => void
  onPickGap: (gap: GapIssue) => void
}

const CLICK_TOLERANCE_PX = 6
const DRAG_THRESHOLD_PX = 4
/** 간격 표시와 선이 이만큼 비슷하게 가까우면 위에 그려진 간격을 고른다 */
const GAP_PRIORITY_PX = 2

export function CadViewer(props: Props): React.JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const coordRef = useRef<HTMLSpanElement>(null)
  const vpRef = useRef(new Viewport())
  const propsRef = useRef(props)
  const frameRef = useRef(0)
  propsRef.current = props

  const requestDraw = (): void => {
    if (frameRef.current) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !ctx) return
      const dpr = window.devicePixelRatio || 1
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const p = propsRef.current
      drawScene(ctx, vpRef.current, p.scene, {
        theme: p.theme,
        hidden: p.hidden,
        checked: p.checked,
        // 아무 레이어도 고르지 않았을 때는 전부 또렷하게
        dimUnchecked: p.dimUnchecked && p.checked.size > 0,
        segments: p.drawing.segments,
        issues: p.issues,
        doneIds: p.doneIds,
        selectedIssue: p.selectedIssue,
        gaps: p.gaps,
        doneKeys: p.doneKeys,
        selectedGap: p.selectedGap,
        selectedSegment: p.selectedSegment
      })
    })
  }

  const fitAll = (): void => {
    vpRef.current.fit(propsRef.current.drawing.bounds)
    requestDraw()
  }

  /** 크기의 3배, 최소 minMm 범위가 보이도록 */
  const zoomAround = (x: number, y: number, size: number, minMm: number): void => {
    const half = Math.max(size * 1.5, minMm / 2 / propsRef.current.drawing.mmPerUnit)
    vpRef.current.fit({ minX: x - half, maxX: x + half, minY: y - half, maxY: y + half }, 0)
    requestDraw()
  }

  useImperativeHandle(props.ref, () => ({
    fitAll,
    zoomToIssue(issue: Issue) {
      const seg = segmentAt(propsRef.current.drawing, issue.segmentId)
      if (!seg) return
      zoomAround(issue.x, issue.y, Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1), 3000)
    },
    zoomToGap(g: GapIssue) {
      const size = Math.hypot(g.x2 - g.x1, g.y2 - g.y1)
      // 1mm 도 안 되는 틈은 눈에 보일 만큼 더 확대한다
      zoomAround(g.x, g.y, size, size * propsRef.current.drawing.mmPerUnit < 20 ? 300 : 3000)
    }
  }))

  // 캔버스 크기를 컨테이너에 맞춤 (고해상도 모니터 대응)
  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const ro = new ResizeObserver(() => {
      const { width, height } = wrap.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      const vp = vpRef.current
      const first = vp.width <= 1
      vp.resize(width, height)
      if (first) vp.fit(propsRef.current.drawing.bounds)
      requestDraw()
    })
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [])

  // 새 도면 → 전체 보기
  useEffect(() => {
    if (vpRef.current.width > 1) fitAll()
  }, [props.fitKey])

  // 표시 상태가 바뀌면 다시 그림
  useEffect(requestDraw, [
    props.scene, props.hidden, props.checked, props.dimUnchecked, props.issues, props.doneIds, props.selectedIssue, props.selectedSegment,
    props.gaps, props.doneKeys, props.selectedGap, props.theme
  ])

  // 마우스: 휠 줌, 드래그 팬, 클릭 선택, 더블클릭 전체 보기
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const vp = vpRef.current
    let drag: { x: number; y: number; moved: boolean } | null = null

    const local = (e: MouseEvent): [number, number] => {
      const r = canvas.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }

    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const [x, y] = local(e)
      vp.zoomAt(x, y, Math.exp(-e.deltaY * 0.0015))
      requestDraw()
    }
    const onDown = (e: MouseEvent): void => {
      if (e.button !== 0 && e.button !== 1) return
      e.preventDefault()
      drag = { x: e.clientX, y: e.clientY, moved: false }
    }
    const onMove = (e: MouseEvent): void => {
      const [x, y] = local(e)
      const [wx, wy] = vp.toWorld(x, y)
      if (coordRef.current) coordRef.current.textContent = `X ${fmt(wx, 2)}   Y ${fmt(wy, 2)}`
      if (!drag) return
      const dx = e.clientX - drag.x
      const dy = e.clientY - drag.y
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
      drag.moved = true
      vp.panBy(dx, dy)
      drag.x = e.clientX
      drag.y = e.clientY
      canvas.style.cursor = 'grabbing'
      requestDraw()
    }
    const onUp = (e: MouseEvent): void => {
      if (!drag) return
      const wasClick = !drag.moved && e.button === 0
      drag = null
      canvas.style.cursor = 'crosshair'
      if (!wasClick) return
      const [x, y] = local(e)
      const [wx, wy] = vp.toWorld(x, y)
      const p = propsRef.current
      const hit = hitTestSegment(p.drawing, (layer) => !p.hidden.has(layer), wx, wy, CLICK_TOLERANCE_PX / vp.scale)
      const gap = hitTestGap(
        p.gaps, wx, wy, CLICK_TOLERANCE_PX / vp.scale, GAP_RING_BELOW_PX / vp.scale, (GAP_RING_RADIUS_PX + 2) / vp.scale
      )
      if (gap && (gap.ring || !hit || gap.distance <= distanceToLine(hit, wx, wy) + GAP_PRIORITY_PX / vp.scale)) p.onPickGap(gap.gap)
      else p.onPickSegment(hit)
    }
    const onDbl = (): void => fitAll()

    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('mousedown', onDown)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    canvas.addEventListener('dblclick', onDbl)
    return () => {
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('mousedown', onDown)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      canvas.removeEventListener('dblclick', onDbl)
    }
  }, [])

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden">
      <canvas ref={canvasRef} className="absolute inset-0 cursor-crosshair" />
      <span
        ref={coordRef}
        className={`pointer-events-none absolute right-2 bottom-2 rounded-md px-2 py-0.5 font-mono text-xs empty:hidden ${OVERLAY[props.theme]}`}
      />
    </div>
  )
}
