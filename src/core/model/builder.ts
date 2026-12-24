import { CHECKABLE, SOURCES } from './geometry'
import { clipArc, clipLine, intersectSpans, type ClipRegion, type Span } from './clip'
import type { Bounds, Drawing, LayerInfo, SourceKind } from './types'
import { mmPerUnitOf } from './types'

export interface ShapeMeta {
  layer: string
  source: SourceKind
  handle: string
  blockPath?: string
  xref?: string
  /** 겹쳐 적용되는 XCLIP 경계들. 모두의 안쪽만 담는다 */
  clips?: readonly ClipRegion[]
}

export interface PolyVertex {
  x: number
  y: number
  /** 다음 정점까지 구간의 볼록도 (0 = 직선) */
  bulge?: number
}

const TWO_PI = Math.PI * 2

/** 한 도면에서 다루는 선+호 최대 개수. 넘으면 나머지는 버리고 경고한다 (메모리 부족으로 멈추는 것 방지) */
export const MAX_SHAPES = 12_000_000

type Column = Float64Array | Uint32Array | Int32Array | Uint8Array

/** 필요한 만큼 자라는 숫자 배열 */
class Grow<T extends Column> {
  private n = 0
  constructor(private a: T) {}
  push(v: number): void {
    if (this.n === this.a.length) {
      const next = new (this.a.constructor as new (len: number) => T)(Math.ceil(this.n * 1.6) + 1024)
      next.set(this.a as never)
      this.a = next
    }
    this.a[this.n++] = v
  }
  /** 남는 자리를 잘라 낸 배열 */
  done(): T {
    const out = this.a.slice(0, this.n) as T
    this.a = this.a.slice(0, 0) as T
    return out
  }
}

/**
 * 파서(DWG)와 내장 샘플이 함께 쓰는 도면 조립기.
 * 좌표는 이미 월드 좌표로 변환된 값을 받는다.
 */
export class DrawingBuilder {
  private readonly seg = {
    xy: new Grow(new Float64Array(0)),
    layer: new Grow(new Uint32Array(0)),
    handle: new Grow(new Uint32Array(0)),
    block: new Grow(new Uint32Array(0)),
    xref: new Grow(new Uint32Array(0)),
    segIndex: new Grow(new Int32Array(0)),
    flags: new Grow(new Uint8Array(0))
  }
  private readonly clipped = {
    id: new Grow(new Uint32Array(0)),
    full: new Grow(new Float64Array(0)),
    primary: new Grow(new Uint32Array(0))
  }
  private readonly arc = { geom: new Grow(new Float64Array(0)), layer: new Grow(new Uint32Array(0)) }
  private segCount = 0
  private arcCount = 0
  private readonly strings: string[] = ['']
  private readonly stringIds = new Map<string, number>([['', 0]])
  /** 최대 개수에 도달해 더 이상 담지 않음 */
  full = false
  readonly warnings: string[] = []
  readonly skipped: Record<string, number> = {}
  insertCount = 0
  private readonly layerMap = new Map<string, LayerInfo>()
  private b: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }

  defineLayer(name: string, color = '#ffffff', off = false, frozen = false): void {
    if (!this.layerMap.has(name)) {
      this.layerMap.set(name, { name, color, off, frozen, segmentCount: 0, arcCount: 0 })
    }
  }

  private layer(name: string): LayerInfo {
    this.defineLayer(name)
    return this.layerMap.get(name)!
  }

  private intern(s: string | undefined): number {
    if (!s) return 0
    let id = this.stringIds.get(s)
    if (id === undefined) {
      id = this.strings.length
      this.strings.push(s)
      this.stringIds.set(s, id)
    }
    return id
  }

  private hasRoom(): boolean {
    if (this.segCount + this.arcCount < MAX_SHAPES) return true
    this.full = true
    return false
  }

  private grow(x: number, y: number): void {
    if (x < this.b.minX) this.b.minX = x
    if (y < this.b.minY) this.b.minY = y
    if (x > this.b.maxX) this.b.maxX = x
    if (y > this.b.maxY) this.b.maxY = y
  }

  skip(type: string): void {
    this.skipped[type] = (this.skipped[type] ?? 0) + 1
  }

  addLine(meta: ShapeMeta, x1: number, y1: number, x2: number, y2: number, checkable = true, segIndex?: number): void {
    if (![x1, y1, x2, y2].every(Number.isFinite)) return
    if (meta.clips) {
      let spans: Span[] = [[0, 1]]
      for (const r of meta.clips) {
        spans = intersectSpans(spans, clipLine(r, x1, y1, x2, y2))
        if (spans.length === 0) return
      }
      if (spans.length > 1 || spans[0]![0] > 0 || spans[0]![1] < 1) {
        // 보이는 조각마다 그리되, 검사는 가장 긴 조각 하나가 대표한다 (같은 오류가 여러 번 잡히지 않게)
        const longest = spans.reduce((m, p, i) => (p[1] - p[0] > spans[m]![1] - spans[m]![0] ? i : m), 0)
        const primary = this.segCount + longest
        const at = (t: number): [number, number] =>
          t === 0 ? [x1, y1] : t === 1 ? [x2, y2] : [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]
        spans.forEach(([t0, t1], i) => {
          const id = this.segCount
          if (!this.pushLine(meta, ...at(t0), ...at(t1), checkable && i === longest, segIndex)) return
          this.clipped.id.push(id)
          this.clipped.primary.push(primary)
          for (const v of [x1, y1, x2, y2]) this.clipped.full.push(v)
        })
        return
      }
    }
    this.pushLine(meta, x1, y1, x2, y2, checkable, segIndex)
  }

  private pushLine(meta: ShapeMeta, x1: number, y1: number, x2: number, y2: number, checkable: boolean, segIndex?: number): boolean {
    if (!this.hasRoom()) return false
    const s = this.seg
    s.xy.push(x1)
    s.xy.push(y1)
    s.xy.push(x2)
    s.xy.push(y2)
    s.layer.push(this.intern(meta.layer))
    s.handle.push(this.intern(meta.handle))
    s.block.push(this.intern(meta.blockPath))
    s.xref.push(this.intern(meta.xref))
    s.segIndex.push(segIndex ?? -1)
    s.flags.push(SOURCES.indexOf(meta.source) | (checkable ? CHECKABLE : 0))
    this.segCount++
    this.layer(meta.layer).segmentCount++
    this.grow(x1, y1)
    this.grow(x2, y2)
    return true
  }

  addArc(meta: ShapeMeta, cx: number, cy: number, r: number, start: number, end: number): void {
    if (![cx, cy, r, start, end].every(Number.isFinite) || r <= 0) return
    if (meta.clips) {
      let sweep = (end - start) % TWO_PI
      if (sweep <= 1e-12) sweep += TWO_PI
      let spans: Span[] = [[0, sweep]]
      for (const c of meta.clips) {
        spans = intersectSpans(spans, clipArc(c, cx, cy, r, start, sweep))
        if (spans.length === 0) return
      }
      if (spans.length > 1 || spans[0]![0] > 0 || spans[0]![1] < sweep) {
        for (const [a, b] of spans) this.pushArc(meta, cx, cy, r, start + a, start + b, true)
        return
      }
    }
    this.pushArc(meta, cx, cy, r, start, end, false)
  }

  private pushArc(meta: ShapeMeta, cx: number, cy: number, r: number, start: number, end: number, isPiece: boolean): void {
    if (!this.hasRoom()) return
    const g = this.arc.geom
    g.push(cx)
    g.push(cy)
    g.push(r)
    g.push(start)
    g.push(end)
    this.arc.layer.push(this.intern(meta.layer))
    this.arcCount++
    this.layer(meta.layer).arcCount++
    if (isPiece) {
      // 크게 휜 호의 일부만 보일 수 있으므로 조각은 보이는 범위만 센다
      const at = (t: number): void => this.grow(cx + r * Math.cos(t), cy + r * Math.sin(t))
      at(start)
      at(end)
      for (let q = Math.ceil(start / (Math.PI / 2)); q * (Math.PI / 2) < end; q++) at(q * (Math.PI / 2))
      return
    }
    // 경계는 원 전체로 근사 (전체보기용이라 충분)
    this.grow(cx - r, cy - r)
    this.grow(cx + r, cy + r)
  }

  addCircle(meta: ShapeMeta, cx: number, cy: number, r: number): void {
    this.addArc(meta, cx, cy, r, 0, TWO_PI)
  }

  /** 직선 구간은 Segment, 볼록(bulge) 구간은 ArcShape 로 분해 */
  addPolyline(meta: ShapeMeta, vertices: PolyVertex[], closed: boolean, checkable = true): void {
    const n = vertices.length
    if (n < 2) return
    const count = closed ? n : n - 1
    for (let i = 0; i < count; i++) {
      const a = vertices[i]!
      const b = vertices[(i + 1) % n]!
      const bulge = a.bulge ?? 0
      if (Math.abs(bulge) < 1e-12) {
        this.addLine(meta, a.x, a.y, b.x, b.y, checkable, i)
      } else {
        const arc = bulgeToArc(a.x, a.y, b.x, b.y, bulge)
        if (arc) this.addArc(meta, arc.cx, arc.cy, arc.r, arc.start, arc.end)
      }
    }
  }

  build(name: string, source: Drawing['source'], insUnits: number, parseMs: number): Drawing {
    const hasGeometry = Number.isFinite(this.b.minX)
    if (this.full) {
      this.warnings.push(`도형이 너무 많아 처음 ${MAX_SHAPES.toLocaleString()}개만 읽었습니다. 나머지는 표시·검사하지 않습니다.`)
    }
    const s = this.seg
    return {
      name,
      source,
      insUnits,
      mmPerUnit: mmPerUnitOf(insUnits),
      layers: [...this.layerMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko')),
      segments: {
        count: this.segCount,
        xy: s.xy.done(),
        layer: s.layer.done(),
        handle: s.handle.done(),
        block: s.block.done(),
        xref: s.xref.done(),
        segIndex: s.segIndex.done(),
        flags: s.flags.done(),
        clipped: { id: this.clipped.id.done(), full: this.clipped.full.done(), primary: this.clipped.primary.done() }
      },
      arcs: { count: this.arcCount, geom: this.arc.geom.done(), layer: this.arc.layer.done() },
      strings: this.strings,
      bounds: hasGeometry ? { ...this.b } : { minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
      stats: { parseMs, skipped: this.skipped, insertCount: this.insertCount },
      warnings: this.warnings,
      xrefs: []
    }
  }
}

/** 폴리선 bulge 구간 → 반시계 방향 호 */
export function bulgeToArc(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bulge: number
): { cx: number; cy: number; r: number; start: number; end: number } | null {
  const dx = x2 - x1
  const dy = y2 - y1
  const chord = Math.hypot(dx, dy)
  if (chord < 1e-12) return null
  const theta = 4 * Math.atan(bulge) // 부호 있는 중심각
  const r = chord / (2 * Math.abs(Math.sin(theta / 2)))
  // 현의 중점에서 중심까지의 거리 (bulge 부호에 따라 왼쪽/오른쪽)
  const h = (chord / 2) * ((1 - bulge * bulge) / (2 * bulge))
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  const cx = mx - (dy / chord) * h
  const cy = my + (dx / chord) * h
  const a1 = Math.atan2(y1 - cy, x1 - cx)
  const a2 = Math.atan2(y2 - cy, x2 - cx)
  // bulge > 0: 반시계(1→2), bulge < 0: 시계 → 반시계로 뒤집어 (2→1)
  return bulge > 0 ? { cx, cy, r, start: a1, end: a2 } : { cx, cy, r, start: a2, end: a1 }
}
