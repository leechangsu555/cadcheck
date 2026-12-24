import { segmentAt } from '../model/geometry'
import type { Drawing, Segment } from '../model/types'
import { judgeSegment } from './engine'
import type { CheckOptions, Issue, LayerCheckSummary } from './types'

/**
 * "수정완료" 표시를 저장할 때 쓰는 선의 고유 키.
 * 좌표까지 포함하므로, 도면에서 선을 고쳤는데 여전히 틀렸다면 다른 키가 되어 다시 "미수정"으로 나타난다.
 */
export function segmentKey(s: Segment): string {
  const f = s.full ?? s
  const c = [f.x1, f.y1, f.x2, f.y2].map((v) => v.toFixed(4)).join(',')
  return [s.xref ?? '', s.handle, s.blockPath ?? '', s.segIndex ?? '', c].join('/')
}

export type StatusFilter = 'all' | 'todo' | 'done'
export type SeverityFilter = 'all' | 'error' | 'warning'

export function filterIssues(
  issues: readonly Issue[],
  severity: SeverityFilter,
  status: StatusFilter,
  doneIds: ReadonlySet<number>
): Issue[] {
  return issues.filter(
    (i) =>
      (severity === 'all' || i.severity === severity) &&
      (status === 'all' || doneIds.has(i.segmentId) === (status === 'done'))
  )
}

export interface LayerProgress extends LayerCheckSummary {
  /** 수정완료로 표시한 건수 (errors/warnings 에서는 빠져 있음) */
  done: number
}

/** 저장된 수정완료 키에 해당하는 선 번호 */
export function findDoneIds(drawing: Drawing, doneKeys: ReadonlySet<string>): Set<number> {
  const ids = new Set<number>()
  if (doneKeys.size === 0) return ids
  // 키를 모든 선마다 만들면 느리므로, 핸들이 같은 선만 추려서 비교한다 (키 = 참조/핸들/…)
  const handles = new Set([...doneKeys].map((k) => k.split('/')[1]))
  const candidate = Uint8Array.from(drawing.strings, (s) => (handles.has(s) ? 1 : 0))
  const { count, handle } = drawing.segments
  for (let i = 0; i < count; i++) {
    if (candidate[handle[i]!] && doneKeys.has(segmentKey(segmentAt(drawing, i)!))) ids.add(i)
  }
  return ids
}

/** 레이어별 "남은" 오류 수 */
export function layerProgress(
  drawing: Drawing,
  perLayer: Record<string, LayerCheckSummary>,
  opts: Omit<CheckOptions, 'layers'>,
  doneIds: ReadonlySet<number>
): Record<string, LayerProgress> {
  const out: Record<string, LayerProgress> = {}
  for (const [name, s] of Object.entries(perLayer)) out[name] = { ...s, done: 0 }
  for (const id of doneIds) {
    const seg = segmentAt(drawing, id)
    const s = seg?.checkable ? out[seg.layer] : undefined
    if (!seg || !s) continue
    // 기준 모듈을 바꿔 지금은 오류가 아닌 선은 세지 않는다
    const j = judgeSegment(seg.full ?? seg, drawing.mmPerUnit, opts)
    if (j.kind !== 'issue') continue
    s.done++
    if (j.severity === 'error') s.errors--
    else s.warnings--
  }
  return out
}
