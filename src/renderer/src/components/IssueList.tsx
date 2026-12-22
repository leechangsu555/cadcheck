import { useEffect, useRef, useState } from 'react'
import type { CheckResult, Issue } from '@core/check/types'
import { fmt, issueKindLabel, zoomCommand } from '@core/check/export'

const MAX_CARDS = 1000
type Filter = 'all' | 'error' | 'warning'

interface Props {
  result: CheckResult | null
  hasCheckedLayers: boolean
  selectedId: number | null
  onSelect: (issue: Issue) => void
  onCopy: (text: string) => void
}

export function filterIssues(issues: readonly Issue[], filter: Filter): Issue[] {
  return filter === 'all' ? [...issues] : issues.filter((i) => i.severity === filter)
}

export function IssueList(p: Props & { filter: Filter; onFilter: (f: Filter) => void }): React.JSX.Element {
  const listRef = useRef<HTMLUListElement>(null)
  const issues = p.result ? filterIssues(p.result.issues, p.filter) : []
  const errors = p.result?.issues.filter((i) => i.severity === 'error').length ?? 0
  const warnings = (p.result?.issues.length ?? 0) - errors

  // 선택된 카드가 보이도록 스크롤 (↑/↓ 이동 시)
  useEffect(() => {
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [p.selectedId])

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-cad-border bg-cad-panel">
      <div className="space-y-2 border-b border-cad-border p-3">
        <div className="flex items-center">
          <span className="font-semibold">오류 목록</span>
          <span className="ml-auto text-xs text-cad-muted">↑ ↓ 키로 이동</span>
        </div>
        <div className="flex gap-1 text-xs">
          <Tab active={p.filter === 'all'} onClick={() => p.onFilter('all')}>전체 {errors + warnings}</Tab>
          <Tab active={p.filter === 'error'} onClick={() => p.onFilter('error')} cls="text-cad-error">비정치수 {errors}</Tab>
          <Tab active={p.filter === 'warning'} onClick={() => p.onFilter('warning')} cls="text-cad-warn">미세 직교 {warnings}</Tab>
        </div>
        {p.result && (
          <div className="text-xs text-cad-muted">
            검사한 선 {p.result.checkedCount.toLocaleString()}개
            {p.result.skippedDiagonal > 0 && ` · 사선 제외 ${p.result.skippedDiagonal.toLocaleString()}`}
          </div>
        )}
      </div>

      {!p.hasCheckedLayers ? (
        <p className="p-4 text-cad-muted">왼쪽에서 검사할 레이어를 체크하세요.<br />(예: A-WALL, A-COLM)</p>
      ) : issues.length === 0 ? (
        <p className="p-4 text-cad-ok">오류가 없습니다. 👍</p>
      ) : (
        <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
          {issues.slice(0, MAX_CARDS).map((it) => (
            <IssueCard key={it.id} issue={it} selected={it.id === p.selectedId} onSelect={p.onSelect} onCopy={p.onCopy} />
          ))}
          {issues.length > MAX_CARDS && (
            <li className="p-3 text-xs text-cad-muted">
              처음 {MAX_CARDS}건만 표시합니다. 전체는 CSV 로 내보내세요.
            </li>
          )}
        </ul>
      )}
    </aside>
  )
}

function IssueCard(props: { issue: Issue; selected: boolean; onSelect: (i: Issue) => void; onCopy: (t: string) => void }): React.JSX.Element {
  const it = props.issue
  const color = it.severity === 'error' ? 'border-cad-error' : 'border-cad-warn'
  const textColor = it.severity === 'error' ? 'text-cad-error' : 'text-cad-warn'
  const [copied, setCopied] = useState(false)
  return (
    <li
      data-selected={props.selected}
      onClick={() => props.onSelect(it)}
      className={`cursor-pointer border-b border-l-4 border-b-cad-border px-3 py-2 ${color} ${
        props.selected ? 'bg-cad-panel-2' : 'hover:bg-cad-panel-2/60'
      }`}
    >
      <div className="flex items-center gap-2">
        <span className="text-xs text-cad-muted">#{it.id}</span>
        <span className={`text-xs font-semibold ${textColor}`}>{issueKindLabel(it)}</span>
        <span className="ml-auto max-w-32 truncate text-xs text-cad-muted" title={it.layer}>{it.layer}</span>
      </div>
      <div className="mt-1 font-mono text-xs leading-5">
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
      </div>
      <div className="mt-1 flex items-center">
        <span className="font-mono text-[11px] text-cad-muted">{fmt(it.x, 1)}, {fmt(it.y, 1)}</span>
        <button
          className="ml-auto rounded border border-cad-border px-2 py-0.5 text-[11px] hover:bg-cad-border"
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
      </div>
    </li>
  )
}

function Tab(props: { active: boolean; onClick: () => void; children: React.ReactNode; cls?: string }): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      className={`flex-1 rounded px-1.5 py-1 ${props.cls ?? ''} ${props.active ? 'bg-cad-border' : 'bg-cad-panel-2 hover:bg-cad-border/60'}`}
    >
      {props.children}
    </button>
  )
}
