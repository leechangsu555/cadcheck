import { useEffect, useRef, useState } from 'react'
import type { CheckResult, Issue } from '@core/check/types'
import { filterIssues, type SeverityFilter, type StatusFilter } from '@core/check/done'
import { MAX_ISSUES } from '@core/check/engine'
import { fmt, issueKindLabel, zoomCommand } from '@core/check/export'

const MAX_CARDS = 1000

interface Props {
  result: CheckResult | null
  hasCheckedLayers: boolean
  selectedId: number | null
  onSelect: (issue: Issue) => void
  onCopy: (text: string) => void
  /** 현재 필터가 적용된 목록 */
  listed: readonly Issue[]
  doneIds: ReadonlySet<number>
  onToggleDone: (issue: Issue) => void
  filter: SeverityFilter
  onFilter: (f: SeverityFilter) => void
  status: StatusFilter
  onStatus: (s: StatusFilter) => void
}

export function IssueList(p: Props): React.JSX.Element {
  const listRef = useRef<HTMLUListElement>(null)
  const issues = p.listed
  const all = p.result?.issues ?? []
  const doneCount = filterIssues(all, 'all', 'done', p.doneIds).length
  const percent = all.length ? Math.floor((doneCount / all.length) * 100) : 0
  // 종류별 개수는 위의 상태 탭(전체/미수정/수정완료)에 맞춘다
  const errors = filterIssues(all, 'error', p.status, p.doneIds).length
  const warnings = filterIssues(all, 'warning', p.status, p.doneIds).length

  // 선택된 카드가 보이도록 스크롤 (↑/↓ 이동 시)
  useEffect(() => {
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [p.selectedId])

  return (
    <>
      <div className="space-y-2 border-b border-cad-border p-3">
        <div className="flex items-center">
          <span className="font-semibold">선 길이·직교 오류</span>
          <span className="ml-auto text-xs text-cad-muted">↑ ↓ 키로 이동</span>
        </div>
        <div className="flex gap-1 text-xs">
          <Tab active={p.status === 'all'} onClick={() => p.onStatus('all')}>전체 {all.length}</Tab>
          <Tab active={p.status === 'todo'} onClick={() => p.onStatus('todo')}>미수정 {all.length - doneCount}</Tab>
          <Tab active={p.status === 'done'} onClick={() => p.onStatus('done')} cls="text-cad-ok">수정완료 {doneCount}</Tab>
        </div>
        {doneCount > 0 && (
          <div className="flex items-center gap-2 text-[11px] text-cad-muted">
            <div className="h-1.5 flex-1 overflow-hidden rounded bg-cad-border">
              <div className="h-full bg-cad-ok" style={{ width: `${percent}%` }} />
            </div>
            {percent}%
          </div>
        )}
        <div className="flex gap-1 text-xs">
          <Tab active={p.filter === 'all'} onClick={() => p.onFilter('all')}>모든 종류</Tab>
          <Tab active={p.filter === 'error'} onClick={() => p.onFilter('error')} cls="text-cad-error">비정치수 {errors}</Tab>
          <Tab active={p.filter === 'warning'} onClick={() => p.onFilter('warning')} cls="text-cad-warn">미세 직교 {warnings}</Tab>
        </div>
        {p.result && (
          <div className="text-xs text-cad-muted">
            검사한 선 {p.result.checkedCount.toLocaleString()}개
            {p.result.skippedDiagonal > 0 && ` · 사선 제외 ${p.result.skippedDiagonal.toLocaleString()}`}
            {p.result.truncated && (
              <p className="mt-1 text-cad-warn">
                오류가 너무 많아 종류별로 {MAX_ISSUES.toLocaleString()}건까지만 담았습니다. 레이어를 나눠서 검사하세요.
              </p>
            )}
          </div>
        )}
      </div>

      {!p.hasCheckedLayers ? (
        <p className="p-4 text-cad-muted">왼쪽에서 검사할 레이어를 체크하세요.<br />(예: A-WALL, A-COLM)</p>
      ) : issues.length === 0 && all.length > 0 ? (
        <p className="p-4 text-cad-muted">{p.status === 'todo' && doneCount === all.length ? '모두 수정완료로 표시했습니다. 👍' : '해당하는 항목이 없습니다.'}</p>
      ) : issues.length === 0 ? (
        <p className="p-4 text-cad-ok">오류가 없습니다. 👍</p>
      ) : (
        <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
          {issues.slice(0, MAX_CARDS).map((it) => (
            <IssueCard
              key={it.segmentId}
              issue={it}
              done={p.doneIds.has(it.segmentId)}
              selected={it.id === p.selectedId}
              onSelect={p.onSelect}
              onCopy={p.onCopy}
              onToggleDone={p.onToggleDone}
            />
          ))}
          {issues.length > MAX_CARDS && (
            <li className="p-3 text-xs text-cad-muted">
              처음 {MAX_CARDS}건만 표시합니다. 전체는 CSV 로 내보내세요.
            </li>
          )}
        </ul>
      )}
    </>
  )
}

function IssueCard(props: {
  issue: Issue
  done: boolean
  selected: boolean
  onSelect: (i: Issue) => void
  onCopy: (t: string) => void
  onToggleDone: (i: Issue) => void
}): React.JSX.Element {
  const it = props.issue
  const color = props.done ? 'border-l-cad-ok' : it.severity === 'error' ? 'border-l-cad-error' : 'border-l-cad-warn'
  const textColor = it.severity === 'error' ? 'text-cad-error' : 'text-cad-warn'
  const [copied, setCopied] = useState(false)
  return (
    <li
      data-selected={props.selected}
      onClick={() => props.onSelect(it)}
      className={`cursor-pointer border-b border-l-4 border-b-cad-border px-3 py-2 ${color} ${
        props.selected ? 'bg-cad-accent-soft' : 'hover:bg-cad-panel-2'
      }`}
    >
      <div className="flex items-center gap-2">
        <span className="text-xs text-cad-muted">#{it.id}</span>
        <span className={`shrink-0 text-xs font-semibold ${props.done ? 'text-cad-muted line-through' : textColor}`}>{issueKindLabel(it)}</span>
        {props.done && <span className="shrink-0 rounded bg-cad-ok px-1 text-[11px] text-white">✓ 수정완료</span>}
        <span className="ml-auto min-w-0 truncate text-xs text-cad-muted" title={it.layer}>{it.layer}</span>
      </div>
      <div className={`mt-1 font-mono text-xs leading-5 ${props.done ? 'opacity-50' : ''}`}>
        {it.length && (
          <div>
            {fmt(it.length.actualMm)} → {fmt(it.length.nearestMm)}{' '}
            <span className="text-cad-error">({it.length.deltaMm > 0 ? '+' : ''}{fmt(it.length.deltaMm)})</span>
          </div>
        )}
        {it.skew && (
          <div className="text-cad-warn">
            {fmt(it.skew.angleDeg)}° · {it.skew.axis === 'H' ? '수평' : '수직'}에서 {fmt(it.skew.offsetMm)}mm
          </div>
        )}
        {it.blockPath && <div className="truncate text-cad-muted" title={it.blockPath}>블록: {it.blockPath}</div>}
        {it.xref && <div className="truncate text-cad-accent" title={it.xref}>참조: {it.xref}</div>}
      </div>
      <div className="mt-1 flex items-center gap-1">
        <span className="font-mono text-[11px] text-cad-muted">{fmt(it.x, 1)}, {fmt(it.y, 1)}</span>
        <button
          className="ml-auto rounded-md border border-cad-border bg-cad-panel px-2 py-0.5 text-[11px] hover:bg-cad-border"
          title={zoomCommand(it)}
          onClick={(e) => {
            e.stopPropagation()
            props.onCopy(zoomCommand(it))
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1200)
          }}
        >
          {copied ? '복사됨 ✓' : 'ZOOM 복사'}
        </button>
        <button
          className={`rounded-md border bg-cad-panel px-2 py-0.5 text-[11px] ${
            props.done ? 'border-cad-border text-cad-muted hover:bg-cad-border' : 'border-cad-ok/60 text-cad-ok hover:bg-cad-ok/10'
          }`}
          onClick={(e) => {
            e.stopPropagation()
            props.onToggleDone(it)
          }}
        >
          {props.done ? '취소' : '수정완료'}
        </button>
      </div>
    </li>
  )
}

export function Tab(props: { active: boolean; onClick: () => void; children: React.ReactNode; cls?: string }): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      className={`flex-1 rounded-lg border px-1.5 py-1 ${props.cls ?? (props.active ? 'text-cad-accent' : '')} ${
        props.active ? 'border-cad-accent/40 bg-cad-accent-soft font-semibold' : 'border-cad-border bg-cad-panel hover:bg-cad-panel-2'
      }`}
    >
      {props.children}
    </button>
  )
}
