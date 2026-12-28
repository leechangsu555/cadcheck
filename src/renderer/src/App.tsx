import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { OpenedFile, UpdateStatus } from '@shared/ipc'
import type { Drawing, Segment } from '@core/model/types'
import { unitsLabel } from '@core/model/types'
import { runCheck } from '@core/check/engine'
import { segmentAt } from '@core/model/geometry'
import { DEFAULT_CHECK_OPTIONS, type CheckOptions, type Issue } from '@core/check/types'
import { filterIssues, findDoneIds, layerProgress, segmentKey, type SeverityFilter, type StatusFilter } from '@core/check/done'
import { gapsToCsv, issuesToCsv } from '@core/check/export'
import { DEFAULT_MAX_GAP_MM, runGapCheck, type GapIssue } from '@core/check/gap'
import { createSampleDrawing } from '@core/sample/sampleDrawing'
import { errorText, parseDrawing } from './services/cadParser'
import { loadDone, saveDone } from './services/doneStore'
import { buildScene } from './canvas/scene'
import { OVERLAY, type CanvasTheme } from './canvas/theme'
import { CadViewer, type CadViewerHandle } from './components/CadViewer'
import { LayerPanel } from './components/LayerPanel'
import { IssueList, Tab } from './components/IssueList'
import { GapList } from './components/GapList'
import { GapInspector, Inspector } from './components/Inspector'
import { XrefStatus } from './components/XrefStatus'
import { StartScreen } from './components/StartScreen'
import { FolderIcon, Logo } from './components/icons'

type Opts = Omit<CheckOptions, 'layers'>
const NO_GAPS: readonly GapIssue[] = []
const THEME_KEY = 'cadcheck.canvasTheme'

export default function App(): React.JSX.Element {
  const [version, setVersion] = useState('')
  const [update, setUpdate] = useState<UpdateStatus>({ state: 'idle' })
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [dimUnchecked, setDimUnchecked] = useState(true)
  const [opts, setOpts] = useState<Opts>(DEFAULT_CHECK_OPTIONS)
  const [filter, setFilter] = useState<SeverityFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  /** 디스크의 도면 경로 (샘플 도면이면 '') */
  const [filePath, setFilePath] = useState('')
  const [doneKeys, setDoneKeys] = useState<ReadonlySet<string>>(new Set())
  /** 선택한 항목이 필터에서 빠졌을 때 ↑/↓ 가 이어질 위치 */
  const lastIndexRef = useRef(0)
  const [selSegId, setSelSegId] = useState<number | null>(null)
  /** 오른쪽 패널·도면 강조: 선 길이 검사 / 선 사이 간격 검사 */
  const [mode, setMode] = useState<'line' | 'gap'>('line')
  /** [간격 검사]를 눌렀을 때 체크돼 있던 레이어. null 이면 아직 검사 전 */
  const [gapLayers, setGapLayers] = useState<ReadonlySet<string> | null>(null)
  const [maxGapMm, setMaxGapMm] = useState(DEFAULT_MAX_GAP_MM)
  const [selGapKey, setSelGapKey] = useState<string | null>(null)
  /** 도면 영역 배경: 검정(기본) / 흰색 (다음 실행 때도 유지) */
  const [theme, setTheme] = useState<CanvasTheme>(() => (localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'))
  const [loading, setLoading] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const viewerRef = useRef<CadViewerHandle>(null)
  const drawingRef = useRef(drawing)
  drawingRef.current = drawing
  /** 새 도면을 열 때마다 증가 → 전체 보기. "다시 읽기"는 보던 위치를 유지 */
  const [openCount, setOpenCount] = useState(0)

  useEffect(() => {
    void window.cadcheck.getAppInfo().then((info) => setVersion(info.version))
    void window.cadcheck.getUpdateStatus().then(setUpdate)
    return window.cadcheck.onUpdateStatus(setUpdate)
  }, [])

  const showToast = (msg: string): void => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2000)
  }

  const toggleTheme = (): void => {
    const next = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    localStorage.setItem(THEME_KEY, next)
  }

  const loadDrawing = (d: Drawing, path: string, checkAll: boolean): void => {
    setDrawing(d)
    setOpenCount((n) => n + 1)
    setFilePath(path)
    setDoneKeys(loadDone(path || d.name))
    lastIndexRef.current = 0
    // 실제 도면은 모든 레이어 검사 해제 상태로 시작 → 사용자가 A-WALL 등만 고른다
    setChecked(checkAll ? new Set(d.layers.map((l) => l.name)) : new Set())
    setHidden(new Set(d.layers.filter((l) => l.off || l.frozen).map((l) => l.name)))
    setSelSegId(null)
    setSelGapKey(null)
    setGapLayers(null)
    setMode('line')
    setError('')
  }

  /** 파일을 받아 분석. keepView 면 체크·숨김 상태를 유지한다 (다시 읽기) */
  const loadFile = useCallback(async (getFile: () => Promise<OpenedFile | null>, keepView = false) => {
    setError('')
    try {
      const f = await getFile()
      if (!f) return
      const path = f.filePath
      setLoading(`${f.fileName} 분석 중…`)
      const d = await parseDrawing(f, setLoading)
      if (!keepView) return loadDrawing(d, path, false)
      // 새로 나타난 레이어(방금 찾은 외부 참조 등)만 도면의 끄기 상태를 따른다
      const known = new Set(drawingRef.current?.layers.map((l) => l.name))
      const added = d.layers.filter((l) => !known.has(l.name) && (l.off || l.frozen)).map((l) => l.name)
      setHidden((h) => new Set([...h, ...added]))
      setDrawing(d)
      setSelSegId(null)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setLoading('')
    }
  }, [])

  const openDialog = (): Promise<void> => loadFile(() => window.cadcheck.openDrawing())
  const reload = (): Promise<void> => loadFile(() => window.cadcheck.reopenDrawing(filePath), true)

  const addXrefFolder = async (): Promise<void> => {
    try {
      if (await window.cadcheck.addXrefFolder()) await reload()
    } catch (e) {
      setError(errorText(e))
    }
  }

  // 드래그&드롭
  useEffect(() => {
    const prevent = (e: DragEvent): void => e.preventDefault()
    const drop = (e: DragEvent): void => {
      e.preventDefault()
      const file = e.dataTransfer?.files[0]
      if (file) void loadFile(() => window.cadcheck.openDropped(file))
    }
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', drop)
    }
  }, [loadFile])

  const scene = useMemo(() => (drawing ? buildScene(drawing) : null), [drawing])
  // 모든 레이어를 한 번에 검사 → 레이어 패널에 오류 개수 미리보기
  const fullResult = useMemo(
    () => (drawing ? runCheck(drawing, { ...opts, layers: new Set(drawing.layers.map((l) => l.name)) }, true) : null),
    [drawing, opts]
  )
  // 오류 목록·도면 강조·CSV 는 체크한 레이어만
  const result = useMemo(() => (drawing ? runCheck(drawing, { ...opts, layers: checked }) : null), [drawing, opts, checked])
  // 수정완료 표시: 저장된 키 → 이번 도면의 선 번호
  const doneIds = useMemo(() => (drawing ? findDoneIds(drawing, doneKeys) : new Set<number>()), [drawing, doneKeys])
  const progress = useMemo(
    () => (drawing && fullResult ? layerProgress(drawing, fullResult.perLayer, opts, doneIds) : undefined),
    [drawing, fullResult, opts, doneIds]
  )
  const listed = useMemo(
    () => (result ? filterIssues(result.issues, filter, status, doneIds) : []),
    [result, filter, status, doneIds]
  )
  const selectedSegment = useMemo<Segment | null>(
    () => (selSegId != null && drawing ? segmentAt(drawing, selSegId) : null),
    [drawing, selSegId]
  )
  const selectedIssue = useMemo(
    () => (mode === 'line' && selSegId != null ? result?.issues.find((i) => i.segmentId === selSegId) ?? null : null),
    [mode, result, selSegId]
  )
  // 버튼을 누른 뒤로는 옵션을 바꾸거나 도면을 다시 읽으면 같은 레이어로 자동으로 다시 잰다
  const gapResult = useMemo(
    () => (drawing && gapLayers ? runGapCheck(drawing, { ...opts, layers: gapLayers, maxGapMm }) : null),
    [drawing, opts, gapLayers, maxGapMm]
  )
  const listedGaps = useMemo(
    () => (gapResult?.issues ?? NO_GAPS).filter((g) => status === 'all' || doneKeys.has(g.key) === (status === 'done')),
    [gapResult, status, doneKeys]
  )
  const selectedGap = useMemo(
    () => (mode === 'gap' && selGapKey ? gapResult?.issues.find((g) => g.key === selGapKey) ?? null : null),
    [mode, gapResult, selGapKey]
  )
  const gapStale = gapLayers != null && (gapLayers.size !== checked.size || [...checked].some((n) => !gapLayers.has(n)))

  const switchMode = (m: 'line' | 'gap'): void => {
    setMode(m)
    setSelSegId(null)
    setSelGapKey(null)
    lastIndexRef.current = 0
  }

  const runGap = (): void => {
    switchMode('gap')
    setLoading('선 사이 간격 검사 중…')
    // 안내가 화면에 먼저 그려진 뒤 계산을 시작한다
    window.setTimeout(() => {
      setGapLayers(new Set(checked))
      setLoading('')
    }, 50)
  }

  const toggleDone = (segmentId: number): void => {
    const seg = drawing && segmentAt(drawing, segmentId)
    if (!seg) return
    toggleKey(segmentKey(seg))
  }

  const toggleKey = (key: string): void => {
    if (!drawing) return
    const next = new Set(doneKeys)
    if (!next.delete(key)) next.add(key)
    setDoneKeys(next)
    if (!saveDone(filePath || drawing.name, next)) setError('수정완료 표시를 저장하지 못했습니다. (저장 공간 부족)')
  }

  // 선택한 항목의 목록 위치를 기억 → "미수정" 탭에서 완료 처리해 사라져도 ↓ 로 다음 항목에 이어진다
  useEffect(() => {
    const idx = selectedGap
      ? listedGaps.indexOf(selectedGap)
      : selectedIssue ? listed.findIndex((i) => i.id === selectedIssue.id) : -1
    if (idx >= 0) lastIndexRef.current = idx
  }, [listed, selectedIssue, listedGaps, selectedGap])

  const selectIssue = (issue: Issue): void => {
    setSelSegId(issue.segmentId)
    viewerRef.current?.zoomToIssue(issue)
  }

  const selectGap = (g: GapIssue): void => {
    setSelSegId(null)
    setSelGapKey(g.key)
    viewerRef.current?.zoomToGap(g)
  }

  // 키보드: ↑/↓ 오류 이동, F 전체 보기, Esc 선택 해제
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const count = mode === 'gap' ? listedGaps.length : listed.length
        if (!count) return
        e.preventDefault()
        const selected = mode === 'gap' ? selectedGap : selectedIssue
        const idx = selectedGap
          ? listedGaps.indexOf(selectedGap)
          : selectedIssue ? listed.findIndex((i) => i.id === selectedIssue.id) : -1
        const last = lastIndexRef.current
        const next =
          e.key === 'ArrowDown'
            ? idx >= 0 ? idx + 1 : selected ? last : 0
            : (idx >= 0 ? idx : last) - 1
        const at = Math.max(0, Math.min(next, count - 1))
        if (mode === 'gap') selectGap(listedGaps[at]!)
        else selectIssue(listed[at]!)
      } else if (e.key === 'f' || e.key === 'F') {
        viewerRef.current?.fitAll()
      } else if (e.key === 'Escape') {
        setSelSegId(null)
        setSelGapKey(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const copy = async (text: string): Promise<void> => {
    await window.cadcheck.copyText(text)
    showToast(`복사됨: ${text}  → AutoCAD 명령줄에 붙여넣기`)
  }

  const exportCsv = async (): Promise<void> => {
    if (!drawing || !result) return
    const base = drawing.name.replace(/\.(dwg|dxf)$/i, '')
    try {
      const saved = await window.cadcheck.saveText({
        defaultFileName: `${base}_${mode === 'gap' ? '간격검사' : '정치수검사'}.csv`,
        content:
          mode === 'gap'
            ? gapsToCsv(gapResult?.issues ?? [], { drawingName: drawing.name, moduleMm: opts.moduleMm, doneKeys })
            : issuesToCsv(result.issues, { drawingName: drawing.name, moduleMm: opts.moduleMm, doneIds }),
        withBom: true
      })
      if (saved) showToast(`저장됨: ${saved}`)
    } catch (e) {
      setError(errorText(e))
    }
  }

  const skippedTypes = Object.entries(drawing?.stats.skipped ?? {}).sort((a, b) => b[1] - a[1])

  return (
    <div className="flex h-full flex-col text-sm">
      {/* ── 상단 툴바 */}
      <header className="flex items-center gap-2 border-b border-cad-border bg-cad-panel px-3 py-2 whitespace-nowrap">
        <Logo size={22} />
        <span className="font-bold">CADCheck</span>
        <span className="text-xs text-cad-muted">v{version}</span>
        <span className="text-cad-border">/</span>
        <span className="min-w-0 truncate font-semibold" title={filePath}>{drawing?.name ?? '열린 도면 없음'}</span>
        <div className="ml-auto flex shrink-0 items-center gap-2 pl-3">
          {update.state === 'downloading' && <span className="text-xs text-cad-muted">업데이트 받는 중 {update.percent}%</span>}
          {update.state === 'downloaded' && (
            <Btn look="accent" onClick={() => void window.cadcheck.installUpdate()}>v{update.version} 재시작하여 업데이트</Btn>
          )}
          {drawing && (
            <>
              <Btn onClick={toggleTheme} title="도면 영역의 배경색을 바꿉니다">배경 {theme === 'light' ? '검정으로' : '흰색으로'}</Btn>
              <Btn onClick={() => viewerRef.current?.fitAll()}>전체 보기 (F)</Btn>
              <Btn onClick={() => void exportCsv()} disabled={!(mode === 'gap' ? gapResult : result)?.issues.length}>CSV 내보내기</Btn>
              <Btn onClick={() => loadDrawing(createSampleDrawing(), '', true)}>샘플 도면</Btn>
              <Btn onClick={() => void reload()} disabled={!filePath || !!loading} title="AutoCAD 에서 저장한 뒤 최신 내용으로 다시 검사">
                다시 읽기
              </Btn>
              <Btn look="ink" onClick={() => void openDialog()}><FolderIcon /> DWG 열기</Btn>
            </>
          )}
        </div>
      </header>

      {/* ── 검사 기준 */}
      {drawing && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-cad-border bg-cad-panel px-3 py-1.5 text-[13px] whitespace-nowrap">
          <label className="flex items-center gap-1.5">
            기준 모듈
            <select
              className="rounded-md border border-cad-border bg-cad-panel px-1.5 py-0.5"
              value={opts.moduleMm}
              onChange={(e) => setOpts({ ...opts, moduleMm: Number(e.target.value) })}
            >
              {[1, 5, 10, 50, 100].map((m) => (
                <option key={m} value={m}>{m} mm</option>
              ))}
            </select>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              className="accent-cad-accent"
              checked={opts.orthoOnly}
              onChange={(e) => setOpts({ ...opts, orthoOnly: e.target.checked })}
            />
            직교선만 길이 검사
          </label>
          <NumField label="미세 직교 ≤" unit="°" value={opts.skewMaxDeg} step={0.1} onChange={(v) => setOpts({ ...opts, skewMaxDeg: v })} />
          <NumField label="허용 오차 ≤" title="이 이하의 차이는 오류로 보지 않습니다. CAD 저장 과정에서 생기는 아주 작은 오차를 거릅니다" unit="mm" value={opts.noiseMm} step={0.001} onChange={(v) => setOpts({ ...opts, noiseMm: v })} />
          <NumField label="최소 길이" unit="mm" value={opts.minLengthMm} step={0.5} onChange={(v) => setOpts({ ...opts, minLengthMm: v })} />
          {mode === 'gap' && <NumField label="최대 간격" unit="mm" value={maxGapMm} step={1000} onChange={setMaxGapMm} />}
        </div>
      )}

      {/* ── 도면 정보 줄 */}
      {drawing && (
        <div className="flex flex-wrap items-center gap-x-4 border-b border-cad-border bg-cad-panel-2 px-3 py-1 text-xs text-cad-muted">
          <span>단위 {unitsLabel(drawing.insUnits)}</span>
          <span>
            선 {drawing.segments.count.toLocaleString()} · 호/원 {drawing.arcs.count.toLocaleString()} · 블록{' '}
            {drawing.stats.insertCount.toLocaleString()}
          </span>
          {drawing.source !== 'sample' && <span>분석 {(drawing.stats.parseMs / 1000).toFixed(1)}초</span>}
          {skippedTypes.length > 0 && (
            <span title="정치수 검사와 화면 표시 대상이 아닌 객체">
              제외: {skippedTypes.map(([t, n]) => `${t} ${n}`).join(', ')}
            </span>
          )}
          <XrefStatus xrefs={drawing.xrefs} onAddFolder={() => void addXrefFolder()} />
          {drawing.warnings.map((w) => (
            <span key={w} className="text-cad-warn">⚠ {w}</span>
          ))}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {drawing && (
          <LayerPanel
            layers={drawing.layers}
            checked={checked}
            hidden={hidden}
            perLayer={progress}
            dimUnchecked={dimUnchecked}
            theme={theme}
            onChecked={setChecked}
            onHidden={setHidden}
            onDimUnchecked={setDimUnchecked}
          />
        )}

        {/* ── 가운데 도면 뷰어 */}
        <main className="relative min-w-0 flex-1 bg-cad-bg">
          {drawing && scene ? (
            <>
              <CadViewer
                ref={viewerRef}
                drawing={drawing}
                scene={scene}
                fitKey={openCount}
                hidden={hidden}
                checked={checked}
                dimUnchecked={dimUnchecked}
                theme={theme}
                issues={mode === 'line' ? result?.issues ?? [] : []}
                doneIds={doneIds}
                selectedIssue={selectedIssue}
                gaps={mode === 'gap' ? gapResult?.issues ?? NO_GAPS : NO_GAPS}
                doneKeys={doneKeys}
                selectedGap={selectedGap}
                selectedSegment={selectedSegment}
                onPickSegment={(seg) => {
                  setSelSegId(seg?.id ?? null)
                  setSelGapKey(null)
                }}
                onPickGap={(g) => {
                  setSelSegId(null)
                  setSelGapKey(g.key)
                }}
              />
              {selectedSegment && (
                <Inspector
                  segment={selectedSegment}
                  mmPerUnit={drawing.mmPerUnit}
                  isIssue={selectedIssue != null}
                  done={doneIds.has(selectedSegment.id)}
                  onToggleDone={() => toggleDone(selectedSegment.id)}
                  onClose={() => setSelSegId(null)}
                />
              )}
              {selectedGap && (
                <GapInspector
                  gap={selectedGap}
                  done={doneKeys.has(selectedGap.key)}
                  onToggleDone={() => toggleKey(selectedGap.key)}
                  onClose={() => setSelGapKey(null)}
                />
              )}
              <div className={`pointer-events-none absolute top-2 left-2 rounded-md px-2 py-1 text-[11px] ${OVERLAY[theme]}`}>
                휠: 확대/축소 · 드래그: 이동 · 더블클릭/F: 전체 보기 · 클릭: {mode === 'gap' ? '간격·선 정보' : '선 정보'}
              </div>
            </>
          ) : (
            !loading && (
              <StartScreen onOpen={() => void openDialog()} onSample={() => loadDrawing(createSampleDrawing(), '', true)} />
            )
          )}
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-cad-bg/70">
              <div className="rounded-xl bg-cad-panel px-5 py-3 shadow-lg ring-1 ring-cad-border">{loading}</div>
            </div>
          )}
          {error && (
            <div className="absolute top-10 left-1/2 max-w-[80%] -translate-x-1/2 rounded-xl bg-cad-error px-4 py-2 text-white">
              {error}
              <button className="ml-3 opacity-70 hover:opacity-100" onClick={() => setError('')}>✕</button>
            </div>
          )}
        </main>

        {drawing && (
          <aside className="flex w-80 shrink-0 flex-col border-l border-cad-border bg-cad-panel">
            <div className="flex gap-1 border-b border-cad-border p-2">
              <Tab active={mode === 'line'} onClick={() => switchMode('line')}>선 길이·직교</Tab>
              <Tab active={mode === 'gap'} onClick={() => switchMode('gap')}>선 사이 간격</Tab>
            </div>
            {mode === 'gap' ? (
              <GapList
                result={gapResult}
                stale={gapStale}
                canRun={checked.size > 0 && !loading}
                onRun={runGap}
                maxGapMm={maxGapMm}
                listed={listedGaps}
                selectedKey={selectedGap?.key ?? null}
                onSelect={selectGap}
                onCopy={(t) => void copy(t)}
                doneKeys={doneKeys}
                onToggleDone={(g) => toggleKey(g.key)}
                status={status}
                onStatus={setStatus}
              />
            ) : (
              <IssueList
                result={result}
                hasCheckedLayers={checked.size > 0}
                selectedId={selectedIssue?.id ?? null}
                onSelect={selectIssue}
                onCopy={(t) => void copy(t)}
                listed={listed}
                doneIds={doneIds}
                onToggleDone={(i) => toggleDone(i.segmentId)}
                filter={filter}
                onFilter={setFilter}
                status={status}
                onStatus={setStatus}
              />
            )}
          </aside>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-4 left-1/2 max-w-[80%] -translate-x-1/2 truncate rounded-full bg-cad-ink px-5 py-2 text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}

const LOOKS = {
  plain: 'border-cad-border bg-cad-panel hover:bg-cad-panel-2',
  ink: 'border-cad-ink bg-cad-ink font-semibold text-white hover:bg-cad-ink/85',
  accent: 'border-cad-accent/40 bg-cad-accent-soft font-semibold text-cad-accent hover:bg-cad-accent/15'
}

function Btn(props: { onClick: () => void; children: React.ReactNode; disabled?: boolean; look?: keyof typeof LOOKS; title?: string }): React.JSX.Element {
  return (
    <button
      title={props.title}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`flex items-center gap-1.5 rounded-full border px-3 py-1 disabled:opacity-40 ${LOOKS[props.look ?? 'plain']}`}
    >
      {props.children}
    </button>
  )
}

function NumField(props: { label: string; title?: string; unit: string; value: number; step: number; onChange: (v: number) => void }): React.JSX.Element {
  return (
    <label className="flex items-center gap-1" title={props.title}>
      {props.label}
      <input
        type="number"
        min={0}
        step={props.step}
        value={props.value}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (Number.isFinite(v) && v >= 0) props.onChange(v)
        }}
        className="w-20 rounded-md border border-cad-border bg-cad-panel px-1 py-0.5 text-right"
      />
      {props.unit}
    </label>
  )
}
