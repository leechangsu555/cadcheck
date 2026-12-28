import { CHECKABLE, clippedIndex } from '../model/geometry'
import type { Drawing } from '../model/types'
import { checkLength } from './engine'
import type { CheckOptions, LengthIssue } from './types'

/**
 * 간격 검사: 선택한 레이어의 선 끝점에서 "선에 직각인 양쪽"과 "선이 끝난 바깥쪽"으로 뻗어
 * 처음 만나는 선까지의 거리를 잰다. (벽↔벽, 벽↔기둥, 개구부 폭 등)
 * - 끝점에서 그 방향으로 이미 선이 이어져 있으면 재지 않는다 (그 거리는 선 길이 검사가 맡는다)
 * - 사선·곡선은 시야를 막기만 하고 거리는 재지 않는다
 */
export interface GapOptions extends CheckOptions {
  /** 이보다 먼 선끼리는 재지 않는다 (mm). 한 파일에 나란히 놓인 다른 평면도끼리 재는 것을 막는다 */
  maxGapMm: number
}

export const DEFAULT_MAX_GAP_MM = 10_000
/** 간격 목록에 담는 최대 개수 */
export const MAX_GAPS = 50_000

export interface GapIssue {
  id: number
  /** 저장용 고유 키 (양 끝 좌표) */
  key: string
  /** 재기 시작한 끝점을 가진 선 */
  segmentA: number
  /** 만난 선 */
  segmentB: number
  layerA: string
  layerB: string
  handleA: string
  handleB: string
  blockA?: string
  blockB?: string
  xrefA?: string
  xrefB?: string
  length: LengthIssue
  /** 잰 위치 (도면 좌표) */
  x1: number
  y1: number
  x2: number
  y2: number
  /** 중점 — 줌 이동용 */
  x: number
  y: number
}

export interface GapResult {
  issues: GapIssue[]
  truncated: boolean
  /** 잰 간격 수 (같은 두 선 사이는 한 번만 센다) */
  measured: number
  elapsedMs: number
}

/** 옆으로 이만큼 비껴 있어도 같은 줄에 있는 선으로 본다 (mm) */
const GRAZE_MM = 0.5
const MAX_CELLS_PER_AXIS = 2048

export function gapKey(x1: number, y1: number, x2: number, y2: number): string {
  const a = `${x1.toFixed(4)},${y1.toFixed(4)}`
  const b = `${x2.toFixed(4)},${y2.toFixed(4)}`
  return `gap/gap/${a < b ? `${a},${b}` : `${b},${a}`}`
}

/** 검사 대상 선만 모은 표. id < 0 이면 시야만 막는 선(호) */
interface Lines {
  n: number
  xy: Float64Array
  id: Int32Array
}

function collect(drawing: Drawing, layers: ReadonlySet<string>): Lines {
  const { segments: g, arcs, strings } = drawing
  const on = Uint8Array.from(strings, (s) => (s && layers.has(s) ? 1 : 0))
  // 호·원은 짧은 현으로 바꿔 시야를 막는 데만 쓴다
  const TAU = Math.PI * 2
  const sweepOf = (i: number): number => {
    const w = arcs.geom[i * 5 + 4]! - arcs.geom[i * 5 + 3]!
    return w <= 0 ? w + TAU : Math.min(w, TAU)
  }
  const chords = (i: number): number => Math.max(1, Math.ceil(sweepOf(i) / (Math.PI / 12)))
  let n = 0
  for (let i = 0; i < g.count; i++) n += on[g.layer[i]!]!
  for (let i = 0; i < arcs.count; i++) if (on[arcs.layer[i]!]) n += chords(i)

  const xy = new Float64Array(n * 4)
  const id = new Int32Array(n)
  let k = 0
  for (let i = 0; i < g.count; i++) {
    if (!on[g.layer[i]!]) continue
    for (let c = 0; c < 4; c++) xy[k * 4 + c] = g.xy[i * 4 + c]!
    id[k++] = i
  }
  for (let i = 0; i < arcs.count; i++) {
    if (!on[arcs.layer[i]!]) continue
    const [cx, cy, r, st] = arcs.geom.subarray(i * 5, i * 5 + 4) as unknown as [number, number, number, number]
    const m = chords(i)
    const step = sweepOf(i) / m
    for (let c = 0; c < m; c++) {
      xy[k * 4] = cx + r * Math.cos(st + step * c)
      xy[k * 4 + 1] = cy + r * Math.sin(st + step * c)
      xy[k * 4 + 2] = cx + r * Math.cos(st + step * (c + 1))
      xy[k * 4 + 3] = cy + r * Math.sin(st + step * (c + 1))
      id[k++] = -1
    }
  }
  return { n, xy, id }
}

/** 선을 바둑판 칸에 나눠 담아, 광선이 지나는 칸의 선만 비교한다 */
class Grid {
  readonly minX: number
  readonly minY: number
  readonly cell: number
  readonly nx: number
  readonly ny: number
  /** 칸 c 의 선 = items[start[c] .. start[c+1]) */
  readonly start: Uint32Array
  readonly items: Uint32Array

  constructor(lines: Lines, pad: number) {
    const { n, xy } = lines
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let i = 0; i < n * 4; i += 2) {
      x0 = Math.min(x0, xy[i]!)
      x1 = Math.max(x1, xy[i]!)
      y0 = Math.min(y0, xy[i + 1]!)
      y1 = Math.max(y1, xy[i + 1]!)
    }
    this.minX = x0 - pad
    this.minY = y0 - pad
    const w = x1 - x0 + pad * 2
    const h = y1 - y0 + pad * 2
    this.cell = Math.max(Math.sqrt((w * h) / n), Math.max(w, h) / MAX_CELLS_PER_AXIS)
    this.nx = Math.floor(w / this.cell) + 1
    this.ny = Math.floor(h / this.cell) + 1

    const start = new Uint32Array(this.nx * this.ny + 1)
    for (let i = 0; i < n; i++) this.eachCell(xy, i, pad, (c) => start[c + 1]!++)
    for (let c = 0; c < start.length - 1; c++) start[c + 1]! += start[c]!
    const fill = start.slice()
    const items = new Uint32Array(start[start.length - 1]!)
    for (let i = 0; i < n; i++) this.eachCell(xy, i, pad, (c) => (items[fill[c]!++] = i))
    this.start = start
    this.items = items
  }

  col(x: number): number {
    return Math.max(0, Math.min(this.nx - 1, Math.floor((x - this.minX) / this.cell)))
  }

  row(y: number): number {
    return Math.max(0, Math.min(this.ny - 1, Math.floor((y - this.minY) / this.cell)))
  }

  /** 선이 (pad 만큼 부풀렸을 때) 지나는 칸. 사선은 줄마다 지나는 구간만 */
  private eachCell(xy: Float64Array, i: number, pad: number, visit: (cell: number) => void): void {
    const o = i * 4
    const ax = xy[o]!, ay = xy[o + 1]!, bx = xy[o + 2]!, by = xy[o + 3]!
    const r0 = this.row(Math.min(ay, by) - pad)
    const r1 = this.row(Math.max(ay, by) + pad)
    const lo = Math.min(ax, bx), hi = Math.max(ax, bx)
    for (let r = r0; r <= r1; r++) {
      let x0 = lo, x1 = hi
      if (r1 > r0 && ay !== by) {
        const at = (y: number): number => ax + (bx - ax) * Math.max(0, Math.min(1, (y - ay) / (by - ay)))
        const p = at(this.minY + r * this.cell - pad)
        const q = at(this.minY + (r + 1) * this.cell + pad)
        x0 = Math.min(p, q)
        x1 = Math.max(p, q)
      }
      const c1 = this.col(x1 + pad)
      for (let c = this.col(x0 - pad); c <= c1; c++) visit(r * this.nx + c)
    }
  }
}

export function runGapCheck(drawing: Drawing, opts: GapOptions): GapResult {
  const t0 = performance.now()
  const { segments: g, strings, mmPerUnit } = drawing
  const lines = collect(drawing, opts.layers)
  const { n, xy, id } = lines
  const done = (issues: GapIssue[], measured: number, truncated: boolean): GapResult => ({
    issues, measured, truncated, elapsedMs: Math.round(performance.now() - t0)
  })
  if (n < 2) return done([], 0, false)

  // 아래 계산은 모두 도면 단위
  const noise = opts.noiseMm / mmPerUnit
  const graze = Math.max(GRAZE_MM / mmPerUnit, noise)
  const maxGap = opts.maxGapMm / mmPerUnit
  const minLen = Math.max(opts.minLengthMm / mmPerUnit, noise)
  const sinSkew = Math.sin((opts.skewMaxDeg * Math.PI) / 180) + 1e-9
  const grid = new Grid(lines, graze)

  /** 같은 두 선 사이는 가장 크게 어긋난 값 하나만 남긴다 */
  const pairs = new Map<number, { a: number; b: number; px: number; py: number; qx: number; qy: number; delta: number }>()

  // 선의 단위 방향 (길이 0 이면 0,0)
  const dirX = new Float64Array(n)
  const dirY = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const dx = xy[i * 4 + 2]! - xy[i * 4]!
    const dy = xy[i * 4 + 3]! - xy[i * 4 + 1]!
    const len = Math.hypot(dx, dy)
    if (len > 0) {
      dirX[i] = dx / len
      dirY[i] = dy / len
    }
  }
  const measurable = (i: number): boolean => id[i]! >= 0 && (g.flags[id[i]!]! & CHECKABLE) !== 0

  const cast = (self: number, px: number, py: number, dx: number, dy: number, isEnd: boolean): void => {
    let best = maxGap
    let hit = -1
    /** 0 = 거리를 잴 수 없는 선, 1 = 같은 줄의 선 끝, 2 = 마주 보는 선 */
    let rank = -1
    let c = grid.col(px)
    let r = grid.row(py)
    const sc = dx > 0 ? 1 : -1
    const sr = dy > 0 ? 1 : -1
    const nextX = grid.minX + (c + (dx > 0 ? 1 : 0)) * grid.cell
    const nextY = grid.minY + (r + (dy > 0 ? 1 : 0)) * grid.cell
    let tx = dx !== 0 ? (nextX - px) / dx : Infinity
    let ty = dy !== 0 ? (nextY - py) / dy : Infinity
    const stepX = dx !== 0 ? grid.cell / Math.abs(dx) : Infinity
    const stepY = dy !== 0 ? grid.cell / Math.abs(dy) : Infinity

    for (;;) {
      const cell = r * grid.nx + c
      for (let k = grid.start[cell]!; k < grid.start[cell + 1]!; k++) {
        const j = grid.items[k]!
        if (j === self) continue
        const o = j * 4
        const ax = xy[o]! - px, ay = xy[o + 1]! - py
        const bx = xy[o + 2]! - px, by = xy[o + 3]! - py
        // s = 광선에서 옆으로 벗어난 거리, t = 광선 방향 거리
        const sa = ay * dx - ax * dy
        const sb = by * dx - bx * dy
        if ((sa > graze && sb > graze) || (sa < -graze && sb < -graze)) continue
        const ta = ax * dx + ay * dy
        const tb = bx * dx + by * dy
        let t: number
        let kind: number
        if (Math.abs(sa) <= graze && Math.abs(sb) <= graze) {
          if (Math.max(ta, tb) <= noise) continue
          t = Math.min(ta, tb)
          if (t <= noise) return // 이미 이 방향으로 선이 이어져 있다
          kind = 1
        } else {
          t = ta + (tb - ta) * Math.max(0, Math.min(1, sa / (sa - sb)))
          const facing = Math.abs(dirX[j]! * dx + dirY[j]! * dy) <= sinSkew
          if (t <= noise) {
            // 선 끝이 직각인 선에 닿아 있으면 그 선의 끝점에서 재는 것으로 충분하다
            if (isEnd && facing && t >= -noise) return
            continue
          }
          kind = facing ? 2 : 0
        }
        if (!measurable(j)) kind = 0
        if (t < best - noise || (t <= best + noise && kind > rank)) {
          best = Math.min(t, best)
          hit = j
          rank = kind
        }
      }
      const reached = Math.min(tx, ty)
      if (reached > best + graze) break
      if (tx <= ty) {
        c += sc
        tx += stepX
        if (c < 0 || c >= grid.nx) break
      } else {
        r += sr
        ty += stepY
        if (r < 0 || r >= grid.ny) break
      }
    }
    if (rank <= 0) return

    const issue = checkLength(best * mmPerUnit, opts.moduleMm, opts.noiseMm)
    const delta = issue ? Math.abs(issue.deltaMm) : 0
    const key = Math.min(self, hit) * n + Math.max(self, hit)
    const prev = pairs.get(key)
    if (!prev || delta > prev.delta + opts.noiseMm) {
      pairs.set(key, { a: self, b: hit, px, py, qx: px + dx * best, qy: py + dy * best, delta })
    }
  }

  const { clipped } = g
  for (let i = 0; i < n; i++) {
    if (!measurable(i)) continue
    const o = i * 4
    const x1 = xy[o]!, y1 = xy[o + 1]!, x2 = xy[o + 2]!, y2 = xy[o + 3]!
    if (Math.hypot(x2 - x1, y2 - y1) < minLen) continue
    let ux = dirX[i]!, uy = dirY[i]!
    // 미세하게 틀어진 선도 정확한 가로/세로 방향으로 잰다
    if (Math.abs(uy) <= sinSkew) {
      ux = Math.sign(ux)
      uy = 0
    } else if (Math.abs(ux) <= sinSkew) {
      ux = 0
      uy = Math.sign(uy)
    } else if (opts.orthoOnly) continue

    // XCLIP 으로 잘린 끝은 진짜 끝점이 아니므로 재지 않는다
    const k = clippedIndex(clipped, id[i]!)
    const f = clipped.full
    const real1 = k < 0 || (x1 === f[k * 4]! && y1 === f[k * 4 + 1]!)
    const real2 = k < 0 || (x2 === f[k * 4 + 2]! && y2 === f[k * 4 + 3]!)
    if (real1) {
      cast(i, x1, y1, -uy, ux, false)
      cast(i, x1, y1, uy, -ux, false)
      cast(i, x1, y1, -ux, -uy, true)
    }
    if (real2) {
      cast(i, x2, y2, -uy, ux, false)
      cast(i, x2, y2, uy, -ux, false)
      cast(i, x2, y2, ux, uy, true)
    }
  }

  // 겹쳐 그린 선 때문에 같은 자리를 두 번 잰 것은 하나로 합친다
  const seen = new Set<string>()
  const issues: GapIssue[] = []
  let truncated = false
  const text = (col: Uint32Array, i: number): string | undefined => strings[col[id[i]!]!] || undefined
  for (const p of pairs.values()) {
    if (p.delta === 0) continue
    if (issues.length >= MAX_GAPS) {
      truncated = true
      break
    }
    const key = gapKey(p.px, p.py, p.qx, p.qy)
    if (seen.has(key)) continue
    seen.add(key)
    issues.push({
      id: 0,
      key,
      segmentA: id[p.a]!,
      segmentB: id[p.b]!,
      layerA: text(g.layer, p.a)!,
      layerB: text(g.layer, p.b)!,
      handleA: text(g.handle, p.a) ?? '',
      handleB: text(g.handle, p.b) ?? '',
      blockA: text(g.block, p.a),
      blockB: text(g.block, p.b),
      xrefA: text(g.xref, p.a),
      xrefB: text(g.xref, p.b),
      length: checkLength(Math.hypot(p.qx - p.px, p.qy - p.py) * mmPerUnit, opts.moduleMm, opts.noiseMm) ?? {
        actualMm: 0, nearestMm: 0, deltaMm: 0
      },
      x1: p.px,
      y1: p.py,
      x2: p.qx,
      y2: p.qy,
      x: (p.px + p.qx) / 2,
      y: (p.py + p.qy) / 2
    })
  }
  issues.sort((a, b) => b.y - a.y || a.x - b.x)
  issues.forEach((it, i) => (it.id = i + 1))
  return done(issues, pairs.size, truncated)
}
