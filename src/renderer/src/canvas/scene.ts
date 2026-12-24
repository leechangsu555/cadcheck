import { clippedIndex, segmentAt } from '@core/model/geometry'
import type { Drawing, Segment } from '@core/model/types'

/**
 * 렌더링용 데이터: 레이어별로 좌표를 Float64Array 에 모아 둔다.
 * (레이어 하나 = beginPath 한 번 + stroke 한 번 → 수만~수십만 개 도형도 빠르게 그림)
 */
export interface LayerGeometry {
  name: string
  color: string
  /** [x1, y1, x2, y2, ...] */
  segs: Float64Array
  /** [cx, cy, r, start, end, ...] */
  arcs: Float64Array
}

export interface Scene {
  layers: LayerGeometry[]
}

export function buildScene(drawing: Drawing): Scene {
  const { segments: g, arcs: a, strings } = drawing
  const layers = drawing.layers.map((l) => ({
    name: l.name,
    color: l.color,
    segs: new Float64Array(l.segmentCount * 4),
    arcs: new Float64Array(l.arcCount * 5),
    si: 0,
    ai: 0
  }))
  const byName = new Map(layers.map((l) => [l.name, l]))
  const byId = strings.map((s) => byName.get(s))

  for (let i = 0; i < g.count; i++) {
    const l = byId[g.layer[i]!]!
    for (let k = i * 4; k < i * 4 + 4; k++) l.segs[l.si++] = g.xy[k]!
  }
  for (let i = 0; i < a.count; i++) {
    const l = byId[a.layer[i]!]!
    for (let k = i * 5; k < i * 5 + 5; k++) l.arcs[l.ai++] = a.geom[k]!
  }
  return { layers: layers.map(({ name, color, segs, arcs }) => ({ name, color, segs, arcs })) }
}

/** 화면 좌표 (px, py) 에서 tolPx 이내의 가장 가까운 선분 */
export function hitTestSegment(
  drawing: Drawing,
  isPickable: (layer: string) => boolean,
  wx: number,
  wy: number,
  tolWorld: number
): Segment | null {
  const { count, xy, layer } = drawing.segments
  const pickable = Uint8Array.from(drawing.strings, (s) => (s && isPickable(s) ? 1 : 0))
  let best = -1
  let bestD = tolWorld * tolWorld
  for (let i = 0; i < count; i++) {
    if (!pickable[layer[i]!]) continue
    const o = i * 4
    const x1 = xy[o]!, y1 = xy[o + 1]!, x2 = xy[o + 2]!, y2 = xy[o + 3]!
    // 빠른 bbox 거르기
    if (wx < Math.min(x1, x2) - tolWorld || wx > Math.max(x1, x2) + tolWorld) continue
    if (wy < Math.min(y1, y2) - tolWorld || wy > Math.max(y1, y2) + tolWorld) continue
    const dx = x2 - x1
    const dy = y2 - y1
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((wx - x1) * dx + (wy - y1) * dy) / len2)) : 0
    const px = x1 + t * dx - wx
    const py = y1 + t * dy - wy
    const d = px * px + py * py
    if (d <= bestD) {
      bestD = d
      best = i
    }
  }
  // XCLIP 으로 여러 조각이 난 선은 어느 조각을 눌러도 검사를 대표하는 조각을 고른다
  const { clipped } = drawing.segments
  const k = clippedIndex(clipped, best)
  return segmentAt(drawing, k < 0 ? best : clipped.primary[k]!)
}
