import { useEffect, useRef } from 'react'
import { fmt, lengthText, zoomCommand } from '@core/check/export'
import { MAX_GAPS, type GapIssue, type GapResult } from '@core/check/gap'
import type { StatusFilter } from '@core/check/done'
import { Tab } from './IssueList'

const MAX_CARDS = 1000

interface Props {
  /** null = 아직 검사하지 않음 */
  result: GapResult | null
  /** 검사한 뒤 레이어 선택이 바뀌었는지 */
  stale: boolean
  canRun: boolean
  onRun: () => void
  maxGapMm: number
  listed: readonly GapIssue[]
  selectedKey: string | null
  onSelect: (g: GapIssue) => void
  onCopy: (text: string) => void
  doneKeys: ReadonlySet<string>
  onToggleDone: (g: GapIssue) => void
  status: StatusFilter
  onStatus: (s: StatusFilter) => void
}

/** 오른쪽 패널의 "선 사이 간격" 목록 */
export function GapList(p: Props): React.JSX.Element {
  const listRef = useRef<HTMLUListElement>(null)
  const all = p.result?.issues ?? []
  const doneCount = all.filter((g) => p.doneKeys.has(g.key)).length

  useEffect(() => {
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [p.selectedKey])

  return (
    <>
      <div className="space-y-2 border-b border-cad-border p-3">
        <button
          onClick={p.onRun}
          disabled={!p.canRun}
          className={`w-full rounded-full border py-1.5 font-semibold disabled:opacity-40 ${
            p.result && !p.stale ? 'border-cad-border bg-cad-panel hover:bg-cad-panel-2' : 'border-cad-accent bg-cad-accent text-white hover:brightness-110'
          }`}
        >
          {p.result ? '선택한 레이어로 다시 검사' : '선택한 레이어 간격 검사'}
        </button>
        {p.stale && <p className="text-xs text-cad-warn">레이어 선택이 바뀌었습니다. 아래는 이전 선택의 결과입니다.</p>}
        {p.result && (
          <>
            <div className="flex gap-1 text-xs">
              <Tab active={p.status === 'all'} onClick={() => p.onStatus('all')}>전체 {all.length}</Tab>
              <Tab active={p.status === 'todo'} onClick={() => p.onStatus('todo')}>미수정 {all.length - doneCount}</Tab>
              <Tab active={p.status === 'done'} onClick={() => p.onStatus('done')} cls="text-cad-ok">수정완료 {doneCount}</Tab>
            </div>
            <div className="text-xs text-cad-muted">
              잰 간격 {p.result.measured.toLocaleString()}곳 · {p.maxGapMm.toLocaleString()}mm 이내
              {p.result.truncated && (
                <p className="mt-1 text-cad-warn">
                  간격 오류가 너무 많아 {MAX_GAPS.toLocaleString()}건까지만 담았습니다. 레이어를 나눠서 검사하세요.
                </p>
              )}
            </div>
          </>
        )}
      </div>

      {!p.result ? (
        <p className="p-4 text-cad-muted">
          왼쪽에서 벽·기둥·조적처럼 간격을 잴 레이어만 체크한 뒤 위 버튼을 누르세요.
          <br /><br />
          각 선의 끝점에서 가로·세로로 처음 만나는 선까지의 거리가 정치수인지 확인합니다.
        </p>
      ) : p.result.measured === 0 ? (
        <p className="p-4 text-cad-muted">선택한 레이어에서 잴 수 있는 간격이 없습니다.</p>
      ) : all.length === 0 ? (
        <p className="p-4 text-cad-ok">간격이 모두 정치수입니다. 👍</p>
      ) : p.listed.length === 0 ? (
        <p className="p-4 text-cad-muted">{p.status === 'todo' ? '모두 수정완료로 표시했습니다. 👍' : '해당하는 항목이 없습니다.'}</p>
      ) : (
        <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
          {p.listed.slice(0, MAX_CARDS).map((g) => (
            <GapCard key={g.key} gap={g} done={p.doneKeys.has(g.key)} selected={g.key === p.selectedKey} {...p} />
          ))}
          {p.listed.length > MAX_CARDS && (
            <li className="p-3 text-xs text-cad-muted">처음 {MAX_CARDS}건만 표시합니다. 전체는 CSV 로 내보내세요.</li>
          )}
        </ul>
      )}
    </>
  )
}

function GapCard(p: Pick<Props, 'onSelect' | 'onCopy' | 'onToggleDone'> & { gap: GapIssue; done: boolean; selected: boolean }): React.JSX.Element {
  const g = p.gap
  const t = lengthText(g.length)
  const sources = [...new Set([g.xrefA, g.xrefB].filter(Boolean))].join(' ↔ ')
  return (
    <li
      data-selected={p.selected}
      onClick={() => p.onSelect(g)}
      className={`cursor-pointer border-b border-l-4 border-b-cad-border px-3 py-2 ${p.done ? 'border-l-cad-ok' : 'border-l-cad-gap'} ${
        p.selected ? 'bg-cad-accent-soft' : 'hover:bg-cad-panel-2'
      }`}
    >
      <div className="flex items-center gap-2">
        <span className="text-xs text-cad-muted">#{g.id}</span>
        <span className={`text-xs font-semibold ${p.done ? 'text-cad-muted line-through' : 'text-cad-gap'}`}>간격 비정치수</span>
        {p.done && <span className="rounded bg-cad-ok px-1 text-[11px] text-white">✓ 수정완료</span>}
      </div>
      <div className={`mt-1 font-mono text-xs leading-5 ${p.done ? 'opacity-50' : ''}`}>
        <div>
          {t.actual} → {t.nearest}{' '}
          <span className="text-cad-gap">({t.delta})</span>
        </div>
        <div className="truncate text-cad-muted" title={g.layerA}>{g.layerA}</div>
        <div className="truncate text-cad-muted" title={g.layerB}>↔ {g.layerB}</div>
        {sources && <div className="truncate text-cad-accent" title={sources}>참조: {sources}</div>}
      </div>
      <div className="mt-1 flex items-center gap-1">
        <span className="font-mono text-[11px] text-cad-muted">{fmt(g.x, 1)}, {fmt(g.y, 1)}</span>
        <button
          className="ml-auto rounded-md border border-cad-border bg-cad-panel px-2 py-0.5 text-[11px] hover:bg-cad-border"
          title={zoomCommand(g)}
          onClick={(e) => {
            e.stopPropagation()
            p.onCopy(zoomCommand(g))
          }}
        >
          ZOOM 복사
        </button>
        <button
          className={`rounded-md border bg-cad-panel px-2 py-0.5 text-[11px] ${
            p.done ? 'border-cad-border text-cad-muted hover:bg-cad-border' : 'border-cad-ok/60 text-cad-ok hover:bg-cad-ok/10'
          }`}
          onClick={(e) => {
            e.stopPropagation()
            p.onToggleDone(g)
          }}
        >
          {p.done ? '취소' : '수정완료'}
        </button>
      </div>
    </li>
  )
}
