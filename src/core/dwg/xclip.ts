import type { DwgDatabase } from '@mlightcad/libredwg-web'
import { makeClipRegion, type ClipRegion } from '../model/clip'
import { apply, type Mat2D } from './transform'

/** 블록 좌표계의 자르기 경계. 해석할 수 없으면 null */
export type XclipMap = Map<string, [number, number][] | null>

type M34 = readonly number[]

/** 3×4 행렬 [행 우선] 의 역변환을 점에 적용 */
function applyInverse(m: M34, x: number, y: number): [number, number, number] | null {
  const [a, b, c, tx, d, e, f, ty, g, h, i, tz] = m as [number, number, number, number, number, number, number, number, number, number, number, number]
  const D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  if (!Number.isFinite(D) || Math.abs(D) < 1e-15) return null
  const px = x - tx, py = y - ty, pz = -tz
  return [
    ((e * i - f * h) * px + (c * h - b * i) * py + (b * f - c * e) * pz) / D,
    ((f * g - d * i) * px + (a * i - c * g) * py + (c * d - a * f) * pz) / D,
    ((d * h - e * g) * px + (b * g - a * h) * py + (a * e - b * d) * pz) / D
  ]
}

/**
 * 도면에 저장된 XCLIP(SPATIAL_FILTER) → INSERT 핸들별 경계.
 * 꼭짓점은 "자를 당시"의 좌표이므로 저장된 두 행렬로 블록 좌표까지 되돌린다.
 * 그래서 자른 뒤 이동·회전한 참조도 맞는다.
 * 소유 관계: INSERT → 확장 사전 → ACAD_FILTER 사전 → SPATIAL_FILTER
 */
export function readXclips(db: DwgDatabase): XclipMap {
  const out: XclipMap = new Map()
  const filters = db.objects?.SPATIAL_FILTER ?? []
  if (filters.length === 0) return out
  const owner = new Map((db.objects.DICTIONARY ?? []).map((d) => [d.handle, d.ownerHandle]))
  for (const f of filters) {
    const insert = owner.get(owner.get(f.ownerHandle) ?? '')
    if (!insert || !f.clipBoundaryVisible) continue // XCLIP 끄기 상태면 전체가 보인다
    let v = f.vertices
    if (v.length === 2) {
      const [p, q] = v as [(typeof v)[0], (typeof v)[0]]
      v = [p, { x: q.x, y: p.y }, q, { x: p.x, y: q.y }]
    }
    const inv = f.invertBlockMatrix
    const pts = v.map((p): [number, number] => {
      const w = applyInverse(f.matrix, p.x, p.y)
      if (!w) return [NaN, NaN]
      return [
        inv[0]! * w[0] + inv[1]! * w[1] + inv[2]! * w[2] + inv[3]!,
        inv[4]! * w[0] + inv[5]! * w[1] + inv[6]! * w[2] + inv[7]!
      ]
    })
    out.set(insert, makeClipRegion(pts) ? pts : null)
  }
  return out
}

/** 블록 좌표 경계 → 월드 좌표 경계 */
export const placeClip = (pts: readonly [number, number][], m: Mat2D): ClipRegion | null =>
  makeClipRegion(pts.map(([x, y]) => apply(m, x, y)))
