import type { ArcShape, Bounds, Drawing, LayerInfo, Segment, SourceKind } from './types'
import { mmPerUnitOf } from './types'

export interface ShapeMeta {
  layer: string
  source: SourceKind
  handle: string
  blockPath?: string
  xref?: string
}

export interface PolyVertex {
  x: number
  y: number
  /** 다음 정점까지 구간의 볼록도 (0 = 직선) */
  bulge?: number
}

const TWO_PI = Math.PI * 2

/**
 * 파서(DWG)와 내장 샘플이 함께 쓰는 도면 조립기.
 * 좌표는 이미 월드 좌표로 변환된 값을 받는다.
 */
export class DrawingBuilder {
  readonly segments: Segment[] = []
  readonly arcs: ArcShape[] = []
  readonly warnings: string[] = []
  readonly skipped: Record<string, number> = {}
  insertCount = 0
  private readonly layerMap = new Map<string, LayerInfo>()
  private nextId = 1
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
    this.segments.push({ id: this.nextId++, ...meta, segIndex, checkable, x1, y1, x2, y2 })
    this.layer(meta.layer).segmentCount++
    this.grow(x1, y1)
    this.grow(x2, y2)
  }

  addArc(meta: ShapeMeta, cx: number, cy: number, r: number, start: number, end: number): void {
    if (![cx, cy, r, start, end].every(Number.isFinite) || r <= 0) return
    this.arcs.push({ id: this.nextId++, ...meta, cx, cy, r, start, end })
    this.layer(meta.layer).arcCount++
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
    return {
      name,
      source,
      insUnits,
      mmPerUnit: mmPerUnitOf(insUnits),
      layers: [...this.layerMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko')),
      segments: this.segments,
      arcs: this.arcs,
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
