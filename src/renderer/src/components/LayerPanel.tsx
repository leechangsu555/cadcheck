import { useMemo, useRef, useState } from 'react'
import type { LayerProgress } from '@core/check/done'
import type { LayerInfo } from '@core/model/types'
import { layerColor, type CanvasTheme } from '../canvas/theme'
import { EyeIcon, EyeOffIcon } from './icons'

interface Props {
  layers: LayerInfo[]
  checked: ReadonlySet<string>
  hidden: ReadonlySet<string>
  /** 레이어별 남은 오류 수 (수정완료 제외) */
  perLayer: Record<string, LayerProgress> | undefined
  dimUnchecked: boolean
  /** 색 견본을 도면에 그려진 색과 맞춘다 */
  theme: CanvasTheme
  onChecked: (next: Set<string>) => void
  onHidden: (next: Set<string>) => void
  onDimUnchecked: (v: boolean) => void
}

const WIDTH_KEY = 'cadcheck.layerPanelWidth'
const MIN_WIDTH = 220
const MAX_WIDTH = 720

type SortMode = 'name' | 'errors'

export function LayerPanel(p: Props): React.JSX.Element {
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortMode>('name')
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(WIDTH_KEY))
    return saved >= MIN_WIDTH && saved <= MAX_WIDTH ? saved : 300
  })
  const asideRef = useRef<HTMLElement>(null)

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = p.layers.filter((l) => !q || l.name.toLowerCase().includes(q))
    if (sort === 'errors') {
      const score = (name: string): number => {
        const s = p.perLayer?.[name]
        return s ? s.errors * 1e6 + s.warnings : 0
      }
      list.sort((a, b) => score(b.name) - score(a.name) || a.name.localeCompare(b.name, 'ko'))
    }
    return list
  }, [p.layers, p.perLayer, search, sort])

  // 오른쪽 경계를 드래그해서 패널 폭 조절 (다음 실행 때도 유지)
  const startResize = (e: React.MouseEvent): void => {
    e.preventDefault()
    const left = asideRef.current?.getBoundingClientRect().left ?? 0
    let last = width
    const onMove = (ev: MouseEvent): void => {
      last = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, ev.clientX - left)))
      setWidth(last)
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      localStorage.setItem(WIDTH_KEY, String(last))
    }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const setAll = (on: boolean): void => {
    const next = new Set(p.checked)
    for (const l of visible) on ? next.add(l.name) : next.delete(l.name)
    p.onChecked(next)
  }
  const toggle = (set: ReadonlySet<string>, name: string, apply: (s: Set<string>) => void): void => {
    const next = new Set(set)
    next.has(name) ? next.delete(name) : next.add(name)
    apply(next)
  }

  return (
    <aside
      ref={asideRef}
      style={{ width }}
      className="relative flex shrink-0 flex-col border-r border-cad-border bg-cad-panel"
    >
      {/* 폭 조절 핸들 */}
      <div
        onMouseDown={startResize}
        title="드래그해서 폭 조절"
        className="absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize hover:bg-cad-accent/40 active:bg-cad-accent/60"
      />
      <div className="space-y-2 border-b border-cad-border p-3">
        <div className="flex items-center">
          <span className="font-semibold">레이어</span>
          <span className="ml-1 text-cad-muted">({p.layers.length})</span>
          <span className="ml-auto text-xs text-cad-muted">{p.checked.size}개 검사 중</span>
        </div>
        <input
          className="w-full rounded-lg border border-cad-border bg-cad-panel px-3 py-1.5 outline-none focus:border-cad-accent"
          placeholder="레이어 검색"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="flex gap-2">
          <SmallBtn onClick={() => setAll(true)}>전체 선택</SmallBtn>
          <SmallBtn onClick={() => setAll(false)}>전체 해제</SmallBtn>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-cad-muted">
          <input
            type="checkbox"
            className="accent-cad-accent"
            checked={p.dimUnchecked}
            onChange={(e) => p.onDimUnchecked(e.target.checked)}
          />
          검사 안 하는 레이어는 흐리게 표시
        </label>
      </div>

      <div className="flex items-center px-3 pt-2 pb-1 text-[11px] text-cad-muted">
        <span className="w-5 whitespace-nowrap" title="검사">검사</span>
        <span className="ml-3 w-5 whitespace-nowrap" title="화면 표시">표시</span>
        <span className="ml-auto flex gap-1">
          정렬
          {(['name', 'errors'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setSort(m)}
              className={`rounded px-1 ${sort === m ? 'bg-cad-accent-soft font-semibold text-cad-accent' : 'hover:text-cad-text'}`}
            >
              {m === 'name' ? '이름' : '오류 많은 순'}
            </button>
          ))}
        </span>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto pb-2">
        {visible.map((l) => {
          const isChecked = p.checked.has(l.name)
          const isHidden = p.hidden.has(l.name)
          const s = p.perLayer?.[l.name]
          return (
            <li key={l.name} className="flex items-center gap-2 px-3 py-1 hover:bg-cad-panel-2">
              <input
                type="checkbox"
                className="w-5 accent-cad-accent"
                title="검사 여부"
                checked={isChecked}
                onChange={() => toggle(p.checked, l.name, p.onChecked)}
              />
              <button
                className={`flex w-5 justify-center ${isHidden ? 'text-cad-muted/60' : 'text-cad-text'}`}
                title={isHidden ? '화면에 표시' : '화면에서 숨기기'}
                onClick={() => toggle(p.hidden, l.name, p.onHidden)}
              >
                {isHidden ? <EyeOffIcon /> : <EyeIcon />}
              </button>
              <span className="h-3 w-3 shrink-0 rounded-sm ring-1 ring-black/15" style={{ background: layerColor(l.color, p.theme), opacity: isHidden ? 0.3 : 1 }} />
              <span
                className={`flex-1 cursor-pointer truncate ${isChecked ? '' : 'text-cad-muted'}`}
                title={`${l.name} — 선 ${l.segmentCount}, 호/원 ${l.arcCount}`}
                onClick={() => toggle(p.checked, l.name, p.onChecked)}
              >
                {l.name}
              </span>
              <Badge checked={isChecked} summary={s} empty={l.segmentCount === 0} />
            </li>
          )
        })}
      </ul>
    </aside>
  )
}

/**
 * 체크한 레이어: 꽉 찬 배지 (빨강 = 비정치수, 주황 = 미세 직교, 초록 = OK)
 * 체크 안 한 레이어: 테두리만 있는 "미리보기" 배지 — 체크하면 오류 목록에 나타남
 */
function Badge({ checked, summary, empty }: { checked: boolean; summary?: LayerProgress; empty: boolean }): React.JSX.Element {
  const base = 'min-w-7 rounded-md px-1 text-center text-xs leading-5 tabular-nums'
  if (empty) return <span className={`${base} text-cad-muted`} title="검사할 선이 없는 레이어">—</span>
  const errors = summary?.errors ?? 0
  const warnings = summary?.warnings ?? 0
  const done = summary?.done ?? 0
  const doneText = done > 0 ? ` · 수정완료 ${done}` : ''
  const hint = checked ? '' : ' (미리보기 — 체크하면 오류 목록에 표시)'
  if (errors === 0 && warnings === 0) {
    return (
      <span
        className={`${base} ${checked ? 'bg-cad-ok text-white' : 'border border-cad-ok/50 text-cad-ok'}`}
        title={`${done > 0 ? '남은 오류 없음' : '오류 없음'}${doneText}${hint}`}
      >
        {done > 0 ? '완료' : 'OK'}
      </span>
    )
  }
  return (
    <span className="flex gap-1" title={`비정치수 ${errors} · 미세 직교 ${warnings}${doneText}${hint}`}>
      {errors > 0 && (
        <span className={`${base} ${checked ? 'bg-cad-error text-white' : 'border border-cad-error/60 text-cad-error'}`}>
          {errors.toLocaleString()}
        </span>
      )}
      {warnings > 0 && (
        <span className={`${base} ${checked ? 'bg-cad-warn text-white' : 'border border-cad-warn/60 text-cad-warn'}`}>
          {warnings.toLocaleString()}
        </span>
      )}
    </span>
  )
}

function SmallBtn(props: { onClick: () => void; children: React.ReactNode }): React.JSX.Element {
  return (
    <button className="flex-1 rounded-lg border border-cad-border bg-cad-panel px-2 py-1 text-xs hover:bg-cad-panel-2" onClick={props.onClick}>
      {props.children}
    </button>
  )
}
