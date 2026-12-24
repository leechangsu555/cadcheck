import type { Bounds } from './types'

const TWO_PI = Math.PI * 2

/** 자르기 경계(다각형). 안쪽만 보인다 */
export interface ClipRegion {
  /** [x, y, x, y, ...] 닫힌 다각형 */
  pts: Float64Array
  bounds: Bounds
  /** 경계선 위에 있는 것으로 볼 거리 */
  tol: number
}

/** 매개변수 구간 [시작, 끝] */
export type Span = [number, number]

export function makeClipRegion(points: readonly (readonly [number, number])[]): ClipRegion | null {
  if (points.length < 3 || !points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const bounds = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
  const size = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
  if (size === 0) return null
  const far = Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX), Math.abs(bounds.minY), Math.abs(bounds.maxY))
  return { pts: Float64Array.from(points.flat()), bounds, tol: size * 1e-9 + far * 1e-11 }
}

function outsideBox(r: ClipRegion, minX: number, minY: number, maxX: number, maxY: number): boolean {
  const { bounds: b, tol } = r
  return maxX < b.minX - tol || minX > b.maxX + tol || maxY < b.minY - tol || minY > b.maxY + tol
}

/** 안쪽이거나 경계선 위 */
export function isInside(r: ClipRegion, x: number, y: number): boolean {
  if (outsideBox(r, x, y, x, y)) return false
  const { pts, tol } = r
  let inside = false
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const ax = pts[j]!, ay = pts[j + 1]!, bx = pts[i]!, by = pts[i + 1]!
    const dx = bx - ax, dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0
    if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= tol) return true
    if (ay > y !== by > y && x < ax + ((y - ay) * dx) / dy) inside = !inside
  }
  return inside
}

/** 자른 위치들 사이 구간 중 안쪽인 것만, 이어지는 것은 합쳐서 */
function keepInside(cuts: number[], end: number, minLen: number, insideAt: (t: number) => boolean): Span[] {
  const ts = [0, ...cuts.filter((t) => t > 0 && t < end).sort((a, b) => a - b), end]
  const out: Span[] = []
  let from = 0
  for (const t of ts) {
    if (t !== end && t - from <= minLen) continue
    if (t - from <= minLen && out.length > 0 && out.at(-1)![1] === from) {
      out.at(-1)![1] = t
    } else if (t > from && insideAt((from + t) / 2)) {
      if (out.length > 0 && out.at(-1)![1] === from) out.at(-1)![1] = t
      else out.push([from, t])
    }
    from = t
  }
  return out.filter(([a, b]) => b - a > minLen)
}

/** 선분에서 보이는 구간 (0~1) */
export function clipLine(r: ClipRegion, x1: number, y1: number, x2: number, y2: number): Span[] {
  if (outsideBox(r, Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2))) return []
  const dx = x2 - x1, dy = y2 - y1
  const len = Math.hypot(dx, dy)
  if (len <= r.tol) return isInside(r, x1, y1) ? [[0, 1]] : []
  const { pts, tol } = r
  const cuts: number[] = []
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const ax = pts[j]! - x1, ay = pts[j + 1]! - y1, bx = pts[i]! - x1, by = pts[i + 1]! - y1
    const da = (dx * ay - dy * ax) / len
    const db = (dx * by - dy * bx) / len
    const ta = (ax * dx + ay * dy) / (len * len)
    if (Math.abs(da) <= tol) cuts.push(ta)
    if (da * db < 0) {
      const tb = (bx * dx + by * dy) / (len * len)
      cuts.push(ta + ((tb - ta) * da) / (da - db))
    }
  }
  return keepInside(cuts, 1, tol / len, (t) => isInside(r, x1 + t * dx, y1 + t * dy))
}

/** 호(반시계)에서 보이는 구간. 시작각에서 잰 각도 (0~sweep) */
export function clipArc(r: ClipRegion, cx: number, cy: number, radius: number, start: number, sweep: number): Span[] {
  if (outsideBox(r, cx - radius, cy - radius, cx + radius, cy + radius)) return []
  const { pts, tol } = r
  const cuts: number[] = []
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const ax = pts[j]! - cx, ay = pts[j + 1]! - cy
    const dx = pts[i]! - cx - ax, dy = pts[i + 1]! - cy - ay
    const a = dx * dx + dy * dy
    if (a === 0) continue
    const b = ax * dx + ay * dy
    const disc = b * b - a * (ax * ax + ay * ay - radius * radius)
    if (disc < 0) continue
    const pad = tol / Math.sqrt(a)
    for (const s of [-1, 1]) {
      const u = (-b + s * Math.sqrt(disc)) / a
      if (u < -pad || u > 1 + pad) continue
      const t = (Math.atan2(ay + u * dy, ax + u * dx) - start) % TWO_PI
      cuts.push(t < 0 ? t + TWO_PI : t)
    }
  }
  return keepInside(cuts, sweep, tol / radius, (t) =>
    isInside(r, cx + radius * Math.cos(start + t), cy + radius * Math.sin(start + t))
  )
}

/** 여러 경계에 모두 들어가는 구간 */
export function intersectSpans(a: Span[], b: Span[]): Span[] {
  const out: Span[] = []
  for (const [a0, a1] of a) {
    for (const [b0, b1] of b) {
      const lo = Math.max(a0, b0), hi = Math.min(a1, b1)
      if (hi > lo) out.push([lo, hi])
    }
  }
  return out
}
