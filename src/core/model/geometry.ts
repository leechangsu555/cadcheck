import type { Segment, SourceKind } from './types'

/**
 * 도형 저장소. 선/호를 객체 배열이 아니라 "열(column)별 숫자 배열"로 보관한다.
 * - 대형 도면(수백만 개)도 선 하나에 약 50바이트만 사용
 * - 워커 → 화면으로 복사 없이 소유권만 넘길 수 있음 (postMessage transfer)
 * 레이어·핸들 같은 문자열은 strings 표의 번호로 저장한다. (0 = 없음)
 */
export interface SegmentData {
  count: number
  /** [x1, y1, x2, y2, ...] */
  xy: Float64Array
  layer: Uint32Array
  handle: Uint32Array
  block: Uint32Array
  xref: Uint32Array
  /** 폴리선 구간 번호, 없으면 -1 */
  segIndex: Int32Array
  /** 하위 비트 = SOURCES 번호, CHECKABLE 비트 = 검사 대상 */
  flags: Uint8Array
  /** XCLIP 경계에서 잘린 선만: xy 는 보이는 부분, 원래 선은 여기에 (번호 오름차순) */
  clipped: ClippedData
}

export interface ClippedData {
  id: Uint32Array
  /** 원래 선 [x1, y1, x2, y2, ...] */
  full: Float64Array
  /** 한 선이 여러 조각이면 검사를 대표하는 조각의 번호 */
  primary: Uint32Array
}

export interface ArcData {
  count: number
  /** [cx, cy, r, start, end, ...] */
  geom: Float64Array
  layer: Uint32Array
}

export const SOURCES: readonly SourceKind[] = ['LINE', 'LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE']
export const CHECKABLE = 0x80

export interface GeometryHolder {
  segments: SegmentData
  strings: string[]
}

/** 잘린 선 표에서의 위치. 잘리지 않은 선이면 -1 */
export function clippedIndex(c: ClippedData, id: number): number {
  let lo = 0
  let hi = c.id.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const v = c.id[mid]!
    if (v === id) return mid
    if (v < id) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}

/** i 번째 선을 객체로 꺼낸다 (id = i) */
export function segmentAt(d: GeometryHolder, i: number): Segment | null {
  const s = d.segments
  if (!(i >= 0 && i < s.count)) return null
  const o = i * 4
  const k = clippedIndex(s.clipped, i)
  const f = s.clipped.full
  return {
    id: i,
    layer: d.strings[s.layer[i]!]!,
    source: SOURCES[s.flags[i]! & ~CHECKABLE]!,
    handle: d.strings[s.handle[i]!]!,
    blockPath: d.strings[s.block[i]!] || undefined,
    xref: d.strings[s.xref[i]!] || undefined,
    segIndex: s.segIndex[i]! >= 0 ? s.segIndex[i]! : undefined,
    checkable: (s.flags[i]! & CHECKABLE) !== 0,
    x1: s.xy[o]!,
    y1: s.xy[o + 1]!,
    x2: s.xy[o + 2]!,
    y2: s.xy[o + 3]!,
    full: k < 0 ? undefined : { x1: f[k * 4]!, y1: f[k * 4 + 1]!, x2: f[k * 4 + 2]!, y2: f[k * 4 + 3]! }
  }
}

export function geometryBuffers(d: { segments: SegmentData; arcs: ArcData }): ArrayBuffer[] {
  const { xy, layer, handle, block, xref, segIndex, flags, clipped } = d.segments
  return [xy, layer, handle, block, xref, segIndex, flags, clipped.id, clipped.full, clipped.primary, d.arcs.geom, d.arcs.layer].map((a) => a.buffer as ArrayBuffer)
}
