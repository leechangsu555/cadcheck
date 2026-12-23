import type { Segment } from '../model/types'
import type { Issue, LayerCheckSummary } from './types'

/**
 * "수정완료" 표시를 저장할 때 쓰는 선의 고유 키.
 * 좌표까지 포함하므로, 도면에서 선을 고쳤는데 여전히 틀렸다면 다른 키가 되어 다시 "미수정"으로 나타난다.
 */
export function segmentKey(s: Segment): string {
  const c = [s.x1, s.y1, s.x2, s.y2].map((v) => v.toFixed(4)).join(',')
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

/** 레이어별 "남은" 오류 수 */
export function layerProgress(
  perLayer: Record<string, LayerCheckSummary>,
  issues: readonly Issue[],
  doneIds: ReadonlySet<number>
): Record<string, LayerProgress> {
  const out: Record<string, LayerProgress> = {}
  for (const [name, s] of Object.entries(perLayer)) out[name] = { ...s, done: 0 }
  if (doneIds.size === 0) return out
  for (const i of issues) {
    const s = out[i.layer]
    if (!s || !doneIds.has(i.segmentId)) continue
    s.done++
    if (i.severity === 'error') s.errors--
    else s.warnings--
  }
  return out
}
