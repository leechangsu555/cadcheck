import type { GapIssue } from '@core/check/gap'
import type { Issue } from '@core/check/types'
import { fmt, lengthText } from '@core/check/export'
import type { SegmentData } from '@core/model/geometry'
import type { Segment } from '@core/model/types'
import type { Scene } from './scene'
import { CANVAS_COLORS, layerColor, type CanvasColors, type CanvasTheme } from './theme'
import type { Viewport } from './viewport'

/** 화면에서 이보다 짧은 간격은 치수선 대신 링으로 표시한다 */
export const GAP_RING_BELOW_PX = 14
export const GAP_RING_RADIUS_PX = 7

export interface DrawOptions {
  theme: CanvasTheme
  hidden: ReadonlySet<string>
  checked: ReadonlySet<string>
  /** 비검사 레이어를 흐리게 */
  dimUnchecked: boolean
  segments: SegmentData
  issues: readonly Issue[]
  /** 수정완료로 표시한 선 (초록) */
  doneIds: ReadonlySet<number>
  selectedIssue: Issue | null
  /** 간격 검사 결과 (간격 화면일 때만) */
  gaps: readonly GapIssue[]
  doneKeys: ReadonlySet<string>
  selectedGap: GapIssue | null
  selectedSegment: Segment | null
}

const TWO_PI = Math.PI * 2
const PATH_CHUNK = 4000

export function drawScene(ctx: CanvasRenderingContext2D, vp: Viewport, scene: Scene, o: DrawOptions): void {
  const COLORS = CANVAS_COLORS[o.theme]
  ctx.fillStyle = COLORS.background
  ctx.fillRect(0, 0, vp.width, vp.height)

  const vb = vp.visibleBounds()
  const s = vp.scale
  const ox = vp.width / 2 - vp.cx * s
  const oy = vp.height / 2 + vp.cy * s
  ctx.lineWidth = 1
  ctx.lineCap = 'butt' // round 보다 훨씬 빠름
  ctx.lineJoin = 'miter'

  // 비검사(흐림) 레이어를 먼저, 검사 레이어를 위에
  const ordered = [...scene.layers].sort((a, b) => Number(o.checked.has(a.name)) - Number(o.checked.has(b.name)))

  for (const layer of ordered) {
    if (o.hidden.has(layer.name)) continue
    ctx.globalAlpha = o.dimUnchecked && !o.checked.has(layer.name) ? 0.22 : 1
    ctx.strokeStyle = layerColor(layer.color, o.theme)
    ctx.beginPath()
    // 경로가 너무 길면 stroke 비용이 커지므로 일정 개수마다 끊어서 그린다
    let pending = 0
    const flush = (): void => {
      if (++pending < PATH_CHUNK) return
      ctx.stroke()
      ctx.beginPath()
      pending = 0
    }

    const g = layer.segs
    for (let i = 0; i < g.length; i += 4) {
      const x1 = g[i]!, y1 = g[i + 1]!, x2 = g[i + 2]!, y2 = g[i + 3]!
      if ((x1 < vb.minX && x2 < vb.minX) || (x1 > vb.maxX && x2 > vb.maxX)) continue
      if ((y1 < vb.minY && y2 < vb.minY) || (y1 > vb.maxY && y2 > vb.maxY)) continue
      const sx1 = x1 * s + ox, sy1 = oy - y1 * s
      const sx2 = x2 * s + ox, sy2 = oy - y2 * s
      if (Math.abs(sx2 - sx1) + Math.abs(sy2 - sy1) < 0.5) continue // 픽셀보다 작은 선은 생략
      ctx.moveTo(sx1, sy1)
      ctx.lineTo(sx2, sy2)
      flush()
    }

    const a = layer.arcs
    for (let i = 0; i < a.length; i += 5) {
      const cx = a[i]!, cy = a[i + 1]!, r = a[i + 2]!, st = a[i + 3]!, en = a[i + 4]!
      if (cx + r < vb.minX || cx - r > vb.maxX || cy + r < vb.minY || cy - r > vb.maxY) continue
      const rs = r * s
      if (rs < 0.5) continue
      let sweep = en - st
      if (sweep <= 0) sweep += TWO_PI
      if (sweep > TWO_PI) sweep = TWO_PI
      const scx = cx * s + ox, scy = oy - cy * s
      const x0 = scx + rs * Math.cos(st), y0 = scy - rs * Math.sin(st)
      ctx.moveTo(x0, y0)
      if (rs * sweep < 3) {
        // 화면에서 몇 픽셀짜리 호는 현(직선)으로 충분
        ctx.lineTo(scx + rs * Math.cos(en), scy - rs * Math.sin(en))
      } else {
        // 도면은 Y 가 위쪽이므로 각도 부호를 뒤집고, 반시계 방향으로 그린다
        ctx.arc(scx, scy, rs, -st, -st - sweep, true)
      }
      flush()
    }
    ctx.stroke()
  }
  ctx.globalAlpha = 1

  drawIssues(ctx, vp, o)
  drawGaps(ctx, vp, o)

  // 오류가 아닌 선을 클릭했을 때만 파란색 강조 (오류 선은 빨강/주황 유지)
  if (o.selectedSegment && o.selectedSegment.id !== o.selectedIssue?.segmentId) {
    strokeSegment(ctx, vp, o.selectedSegment, COLORS.selected, 3)
    drawEndpoints(ctx, vp, o.selectedSegment, COLORS.selected)
  }
}

function drawIssues(ctx: CanvasRenderingContext2D, vp: Viewport, o: DrawOptions): void {
  const COLORS = CANVAS_COLORS[o.theme]
  const vb = vp.visibleBounds()
  const { xy } = o.segments
  // 수정완료(초록) → 주황 → 빨강 순으로 그려 남은 오류가 항상 위에 보이게
  for (const kind of ['done', 'warning', 'error'] as const) {
    ctx.strokeStyle = COLORS[kind]
    ctx.lineWidth = 2.5
    ctx.beginPath()
    const rings: [number, number][] = []
    // 축소해서 보면 링이 수만 개 겹치므로 화면 4px 칸마다 하나만 그린다
    const ringCells = new Set<number>()
    let pending = 0
    for (const it of o.issues) {
      if ((o.doneIds.has(it.segmentId) ? 'done' : it.severity) !== kind || o.hidden.has(it.layer)) continue
      const i = it.segmentId * 4
      const x1 = xy[i]!, y1 = xy[i + 1]!, x2 = xy[i + 2]!, y2 = xy[i + 3]!
      if (it.x < vb.minX || it.x > vb.maxX || it.y < vb.minY || it.y > vb.maxY) {
        // 중점이 화면 밖이어도 선이 걸쳐 있을 수 있으니 bbox 로 한 번 더 확인
        if (Math.max(x1, x2) < vb.minX || Math.min(x1, x2) > vb.maxX) continue
        if (Math.max(y1, y2) < vb.minY || Math.min(y1, y2) > vb.maxY) continue
      }
      const px = it.sizeUnits * vp.scale
      // 축소해서 보면 선이 작아 안 보이므로 링 표시
      if (px < 24) {
        const rx = vp.toScreenX(it.x), ry = vp.toScreenY(it.y)
        const cell = Math.round(rx / 4) * 100_000 + Math.round(ry / 4)
        if (!ringCells.has(cell)) {
          ringCells.add(cell)
          rings.push([rx, ry])
        }
        if (px < 1) continue
      }
      ctx.moveTo(vp.toScreenX(x1), vp.toScreenY(y1))
      ctx.lineTo(vp.toScreenX(x2), vp.toScreenY(y2))
      if (++pending >= PATH_CHUNK) {
        ctx.stroke()
        ctx.beginPath()
        pending = 0
      }
    }
    ctx.stroke()
    ctx.lineWidth = 1.5
    ctx.beginPath()
    for (const [x, y] of rings) {
      ctx.moveTo(x + 7, y)
      ctx.arc(x, y, 7, 0, TWO_PI)
    }
    ctx.stroke()
  }

  const sel = o.selectedIssue
  if (sel) {
    const seg = o.selectedSegment
    if (seg) {
      const done = o.doneIds.has(sel.segmentId)
      const color = done ? COLORS.done : COLORS[sel.severity]
      strokeSegment(ctx, vp, seg, color, 5)
      drawEndpoints(ctx, vp, seg, COLORS.point)
      drawCallout(ctx, vp, COLORS, sel, color, issueText(sel, done))
    }
  }
}

/** 간격을 치수선처럼 (양 끝에 짧은 직각 표시) 그린다 */
function gapPath(ctx: CanvasRenderingContext2D, vp: Viewport, g: GapIssue, tick: number): void {
  const x1 = vp.toScreenX(g.x1), y1 = vp.toScreenY(g.y1), x2 = vp.toScreenX(g.x2), y2 = vp.toScreenY(g.y2)
  const len = Math.hypot(x2 - x1, y2 - y1) || 1
  const nx = (-(y2 - y1) / len) * tick, ny = ((x2 - x1) / len) * tick
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  for (const [x, y] of [[x1, y1], [x2, y2]] as const) {
    ctx.moveTo(x - nx, y - ny)
    ctx.lineTo(x + nx, y + ny)
  }
}

function drawGaps(ctx: CanvasRenderingContext2D, vp: Viewport, o: DrawOptions): void {
  if (!o.gaps.length) return
  const COLORS = CANVAS_COLORS[o.theme]
  const vb = vp.visibleBounds()
  for (const done of [true, false]) {
    ctx.strokeStyle = done ? COLORS.done : COLORS.gap
    ctx.lineWidth = 1.5
    ctx.beginPath()
    const cells = new Set<number>()
    for (const g of o.gaps) {
      if (o.doneKeys.has(g.key) !== done) continue
      if (Math.max(g.x1, g.x2) < vb.minX || Math.min(g.x1, g.x2) > vb.maxX) continue
      if (Math.max(g.y1, g.y2) < vb.minY || Math.min(g.y1, g.y2) > vb.maxY) continue
      if (Math.hypot(g.x2 - g.x1, g.y2 - g.y1) * vp.scale >= GAP_RING_BELOW_PX) {
        gapPath(ctx, vp, g, 5)
        continue
      }
      // 화면에서 너무 작으면 링으로 (4px 칸마다 하나)
      const x = vp.toScreenX(g.x), y = vp.toScreenY(g.y)
      const cell = Math.round(x / 4) * 100_000 + Math.round(y / 4)
      if (cells.has(cell)) continue
      cells.add(cell)
      ctx.moveTo(x + GAP_RING_RADIUS_PX, y)
      ctx.arc(x, y, GAP_RING_RADIUS_PX, 0, TWO_PI)
    }
    ctx.stroke()
  }

  const g = o.selectedGap
  if (!g) return
  const done = o.doneKeys.has(g.key)
  const color = done ? COLORS.done : COLORS.gap
  ctx.strokeStyle = color
  ctx.lineWidth = 4
  ctx.beginPath()
  gapPath(ctx, vp, g, 9)
  ctx.stroke()
  const t = lengthText(g.length)
  drawCallout(ctx, vp, COLORS, g, color, [
    ...(done ? ['✓ 수정완료'] : []),
    `간격 ${t.actual} mm`,
    `정치수 ${t.nearest}  (${t.delta})`,
    `#${g.id}  ${g.layerA === g.layerB ? g.layerA : `${g.layerA} ↔ ${g.layerB}`}`
  ])
}

function strokeSegment(ctx: CanvasRenderingContext2D, vp: Viewport, seg: Segment, color: string, width: number): void {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(vp.toScreenX(seg.x1), vp.toScreenY(seg.y1))
  ctx.lineTo(vp.toScreenX(seg.x2), vp.toScreenY(seg.y2))
  ctx.stroke()
}

function drawEndpoints(ctx: CanvasRenderingContext2D, vp: Viewport, seg: Segment, color: string): void {
  ctx.fillStyle = color
  for (const [x, y] of [[seg.x1, seg.y1], [seg.x2, seg.y2]] as const) {
    ctx.fillRect(vp.toScreenX(x) - 3, vp.toScreenY(y) - 3, 6, 6)
  }
}

function issueText(it: Issue, done: boolean): string[] {
  const lines: string[] = done ? ['✓ 수정완료'] : []
  if (it.length) {
    const t = lengthText(it.length)
    lines.push(`길이 ${t.actual} mm`)
    lines.push(`정치수 ${t.nearest}  (${t.delta})`)
  }
  if (it.skew) {
    lines.push(`각도 ${fmt(it.skew.angleDeg)}°  (${it.skew.deviationDeg > 0 ? '+' : ''}${fmt(it.skew.deviationDeg)}°)`)
    lines.push(`${it.skew.axis === 'H' ? '수평' : '수직'}에서 ${fmt(it.skew.offsetMm)} mm 어긋남`)
  }
  lines.push(`#${it.id}  ${it.layer}`)
  return lines
}

/** 선택한 오류 옆에 치수 콜아웃 (마지막 줄은 흐리게) */
function drawCallout(
  ctx: CanvasRenderingContext2D,
  vp: Viewport,
  colors: CanvasColors,
  it: { x: number; y: number },
  color: string,
  lines: string[]
): void {
  ctx.font = '12px Consolas, "Cascadia Mono", monospace'
  const pad = 8
  const lh = 17
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2
  const h = lines.length * lh + pad * 2 - 4
  const ax = vp.toScreenX(it.x)
  const ay = vp.toScreenY(it.y)
  // 화면 안쪽으로 박스 배치
  let bx = ax + 24
  let by = ay - h - 24
  if (bx + w > vp.width - 8) bx = ax - w - 24
  if (by < 8) by = ay + 24

  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  ctx.lineTo(bx + (bx > ax ? 0 : w), by + (by > ay ? 0 : h))
  ctx.stroke()

  ctx.fillStyle = colors.calloutBg
  ctx.fillRect(bx, by, w, h)
  ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1)
  ctx.textBaseline = 'top'
  lines.forEach((l, i) => {
    ctx.fillStyle = i === lines.length - 1 ? colors.calloutMuted : colors.calloutText
    ctx.fillText(l, bx + pad, by + pad + i * lh)
  })
}
