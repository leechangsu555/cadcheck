import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { OpenedFile, UpdateStatus } from '@shared/ipc'
import type { Drawing, Segment } from '@core/model/types'
import { unitsLabel } from '@core/model/types'
import { runCheck } from '@core/check/engine'
import { selectLayers } from '@core/check/select'
import { DEFAULT_CHECK_OPTIONS, type CheckOptions, type Issue } from '@core/check/types'
import { filterIssues, layerProgress, segmentKey, type SeverityFilter, type StatusFilter } from '@core/check/done'
import { issuesToCsv } from '@core/check/export'
import { createSampleDrawing } from '@core/sample/sampleDrawing'
import { errorText, parseDrawing } from './services/cadParser'
import { loadDone, saveDone } from './services/doneStore'
import { buildScene } from './canvas/scene'
import { CadViewer, type CadViewerHandle } from './components/CadViewer'
import { LayerPanel } from './components/LayerPanel'
import { IssueList } from './components/IssueList'
import { Inspector } from './components/Inspector'
import { XrefStatus } from './components/XrefStatus'

type Opts = Omit<CheckOptions, 'layers'>

const NO_IDS: ReadonlySet<number> = new Set()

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
    () => (drawing ? runCheck(drawing, { ...opts, layers: new Set(drawing.layers.map((l) => l.name)) }) : null),
    [drawing, opts]
  )
  // 오류 목록·도면 강조·CSV 는 체크한 레이어만
  const result = useMemo(() => (fullResult ? selectLayers(fullResult, checked) : null), [fullResult, checked])
  // 수정완료 표시: 저장된 키 → 이번 검사 결과의 선 id
  const doneIds = useMemo(() => {
    if (!fullResult || !scene || doneKeys.size === 0) return NO_IDS
    const ids = new Set<number>()
    for (const i of fullResult.issues) {
      const seg = scene.segById.get(i.segmentId)
      if (seg && doneKeys.has(segmentKey(seg))) ids.add(i.segmentId)
    }
    return ids
  }, [fullResult, scene, doneKeys])
  const progress = useMemo(
    () => (fullResult ? layerProgress(fullResult.perLayer, fullResult.issues, doneIds) : undefined),
    [fullResult, doneIds]
  )
  const listed = useMemo(
    () => (result ? filterIssues(result.issues, filter, status, doneIds) : []),
    [result, filter, status, doneIds]
  )
  const selectedSegment: Segment | null = (selSegId != null && scene?.segById.get(selSegId)) || null
  const selectedIssue = useMemo(
    () => (selSegId != null ? result?.issues.find((i) => i.segmentId === selSegId) ?? null : null),
    [result, selSegId]
  )

  const toggleDone = (segmentId: number): void => {
    const seg = scene?.segById.get(segmentId)
    if (!seg || !drawing) return
    const key = segmentKey(seg)
    const next = new Set(doneKeys)
    if (!next.delete(key)) next.add(key)
    setDoneKeys(next)
    if (!saveDone(filePath || drawing.name, next)) setError('수정완료 표시를 저장하지 못했습니다. (저장 공간 부족)')
  }

  // 선택한 항목의 목록 위치를 기억 → "미수정" 탭에서 완료 처리해 사라져도 ↓ 로 다음 항목에 이어진다
  useEffect(() => {
    const idx = selectedIssue ? listed.findIndex((i) => i.id === selectedIssue.id) : -1
    if (idx >= 0) lastIndexRef.current = idx
  }, [listed, selectedIssue])

  const selectIssue = (issue: Issue): void => {
    setSelSegId(issue.segmentId)
    viewerRef.current?.zoomToIssue(issue)
  }

  // 키보드: ↑/↓ 오류 이동, F 전체 보기, Esc 선택 해제
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!listed.length) return
        e.preventDefault()
        const idx = selectedIssue ? listed.findIndex((i) => i.id === selectedIssue.id) : -1
        const last = lastIndexRef.current
        const next =
          e.key === 'ArrowDown'
            ? idx >= 0 ? idx + 1 : selectedIssue ? last : 0
            : (idx >= 0 ? idx : last) - 1
        selectIssue(listed[Math.max(0, Math.min(next, listed.length - 1))]!)
      } else if (e.key === 'f' || e.key === 'F') {
        viewerRef.current?.fitAll()
      } else if (e.key === 'Escape') {
        setSelSegId(null)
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
        defaultFileName: `${base}_정치수검사.csv`,
        content: issuesToCsv(result.issues, { drawingName: drawing.name, moduleMm: opts.moduleMm, doneIds }),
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
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-cad-border bg-cad-panel px-3 py-2">
        <span className="font-semibold">CADCheck</span>
        <span className="text-xs text-cad-muted">v{version}</span>
        <Sep />
        <Btn onClick={() => void openDialog()}>DWG 열기</Btn>
        <Btn onClick={() => loadDrawing(createSampleDrawing(), '', true)}>샘플 도면</Btn>
        <Btn onClick={() => void reload()} disabled={!filePath || !!loading} title="AutoCAD 에서 저장한 뒤 최신 내용으로 다시 검사">
          다시 읽기
        </Btn>
        <Sep />
        <label className="flex items-center gap-1.5">
          기준 모듈
          <select
            className="rounded border border-cad-border bg-cad-bg px-1.5 py-0.5"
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
        <NumField label="노이즈 ≤" unit="mm" value={opts.noiseMm} step={0.00001} onChange={(v) => setOpts({ ...opts, noiseMm: v })} />
        <NumField label="최소 길이" unit="mm" value={opts.minLengthMm} step={0.5} onChange={(v) => setOpts({ ...opts, minLengthMm: v })} />
        <div className="ml-auto flex items-center gap-2">
          {update.state === 'downloading' && <span className="text-xs text-cad-muted">업데이트 받는 중 {update.percent}%</span>}
          {update.state === 'downloaded' && (
            <Btn primary onClick={() => void window.cadcheck.installUpdate()}>v{update.version} 재시작하여 업데이트</Btn>
          )}
          <Btn onClick={() => viewerRef.current?.fitAll()} disabled={!drawing}>전체 보기 (F)</Btn>
          <Btn onClick={() => void exportCsv()} disabled={!result?.issues.length}>CSV 내보내기</Btn>
        </div>
      </header>

      {/* ── 도면 정보 줄 */}
      {drawing && (
        <div className="flex flex-wrap items-center gap-x-4 border-b border-cad-border bg-cad-panel-2 px-3 py-1 text-xs text-cad-muted">
          <span className="font-semibold text-cad-text">{drawing.name}</span>
          <span>단위 {unitsLabel(drawing.insUnits)}</span>
          <span>
            선 {drawing.segments.length.toLocaleString()} · 호/원 {drawing.arcs.length.toLocaleString()} · 블록{' '}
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
            onChecked={setChecked}
            onHidden={setHidden}
            onDimUnchecked={setDimUnchecked}
          />
        )}

        {/* ── 가운데 도면 뷰어 */}
        <main className="relative min-w-0 flex-1 bg-[#1b1f24]">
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
                issues={result?.issues ?? []}
                doneIds={doneIds}
                selectedIssue={selectedIssue}
                selectedSegment={selectedSegment}
                onPickSegment={(seg) => setSelSegId(seg?.id ?? null)}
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
              <div className="pointer-events-none absolute top-2 left-2 rounded bg-black/50 px-2 py-1 text-[11px] text-cad-muted">
                휠: 확대/축소 · 드래그: 이동 · 더블클릭/F: 전체 보기 · 클릭: 선 정보
              </div>
            </>
          ) : (
            !loading && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-cad-muted">
                <p className="text-base text-cad-text">DWG 파일을 이 창에 끌어다 놓거나 [DWG 열기]를 누르세요.</p>
                <p>파일이 없으면 [샘플 도면]으로 바로 확인할 수 있어요.</p>
              </div>
            )
          )}
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50">
              <div className="rounded bg-cad-panel px-5 py-3 shadow-lg ring-1 ring-cad-border">{loading}</div>
            </div>
          )}
          {error && (
            <div className="absolute top-10 left-1/2 max-w-[80%] -translate-x-1/2 rounded bg-cad-error/90 px-4 py-2 text-white">
              {error}
              <button className="ml-3 opacity-70 hover:opacity-100" onClick={() => setError('')}>✕</button>
            </div>
          )}
        </main>

        {drawing && (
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
      </div>

      {toast && (
        <div className="fixed bottom-4 left-1/2 max-w-[80%] -translate-x-1/2 truncate rounded bg-cad-panel-2 px-4 py-2 shadow-lg ring-1 ring-cad-border">
          {toast}
        </div>
      )}
    </div>
  )
}

const Sep = (): React.JSX.Element => <div className="h-5 w-px bg-cad-border" />

function Btn(props: { onClick: () => void; children: React.ReactNode; disabled?: boolean; primary?: boolean; title?: string }): React.JSX.Element {
  return (
    <button
      title={props.title}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`rounded px-3 py-1 disabled:opacity-40 ${
        props.primary ? 'bg-cad-accent text-white' : 'bg-cad-panel-2 hover:bg-cad-border'
      }`}
    >
      {props.children}
    </button>
  )
}

function NumField(props: { label: string; unit: string; value: number; step: number; onChange: (v: number) => void }): React.JSX.Element {
  return (
    <label className="flex items-center gap-1">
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
        className="w-20 rounded border border-cad-border bg-cad-bg px-1 py-0.5 text-right"
      />
      {props.unit}
    </label>
  )
}
