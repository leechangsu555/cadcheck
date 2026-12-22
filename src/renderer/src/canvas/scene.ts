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
  segById: Map<number, Segment>
}

export function buildScene(drawing: Drawing): Scene {
  const segCount = new Map<string, number>()
  const arcCount = new Map<string, number>()
  for (const s of drawing.segments) segCount.set(s.layer, (segCount.get(s.layer) ?? 0) + 1)
  for (const a of drawing.arcs) arcCount.set(a.layer, (arcCount.get(a.layer) ?? 0) + 1)

  const byName = new Map<string, LayerGeometry & { si: number; ai: number }>()
  for (const l of drawing.layers) {
    byName.set(l.name, {
      name: l.name,
      color: l.color,
      segs: new Float64Array((segCount.get(l.name) ?? 0) * 4),
      arcs: new Float64Array((arcCount.get(l.name) ?? 0) * 5),
      si: 0,
      ai: 0
    })
  }

  const segById = new Map<number, Segment>()
  for (const s of drawing.segments) {
    segById.set(s.id, s)
    const g = byName.get(s.layer)
    if (!g) continue
    g.segs[g.si++] = s.x1
    g.segs[g.si++] = s.y1
    g.segs[g.si++] = s.x2
    g.segs[g.si++] = s.y2
  }
  for (const a of drawing.arcs) {
    const g = byName.get(a.layer)
    if (!g) continue
    g.arcs[g.ai++] = a.cx
    g.arcs[g.ai++] = a.cy
    g.arcs[g.ai++] = a.r
    g.arcs[g.ai++] = a.start
    g.arcs[g.ai++] = a.end
  }

  return {
    layers: [...byName.values()].map(({ name, color, segs, arcs }) => ({ name, color, segs, arcs })),
    segById
  }
}

/** 화면 좌표 (px, py) 에서 tolPx 이내의 가장 가까운 선분 */
export function hitTestSegment(
  drawing: Drawing,
  isPickable: (layer: string) => boolean,
  wx: number,
  wy: number,
  tolWorld: number
): Segment | null {
  let best: Segment | null = null
  let bestD = tolWorld * tolWorld
  for (const s of drawing.segments) {
    if (!isPickable(s.layer)) continue
    // 빠른 bbox 거르기
    if (wx < Math.min(s.x1, s.x2) - tolWorld || wx > Math.max(s.x1, s.x2) + tolWorld) continue
    if (wy < Math.min(s.y1, s.y2) - tolWorld || wy > Math.max(s.y1, s.y2) + tolWorld) continue
    const dx = s.x2 - s.x1
    const dy = s.y2 - s.y1
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((wx - s.x1) * dx + (wy - s.y1) * dy) / len2)) : 0
    const px = s.x1 + t * dx - wx
    const py = s.y1 + t * dy - wy
    const d = px * px + py * py
    if (d <= bestD) {
      bestD = d
      best = s
    }
  }
  return best
}
