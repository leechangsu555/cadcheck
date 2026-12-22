import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { UpdateStatus } from '@shared/ipc'
import type { Drawing, Segment } from '@core/model/types'
import { unitsLabel } from '@core/model/types'
import { runCheck } from '@core/check/engine'
import { selectLayers } from '@core/check/select'
import { DEFAULT_CHECK_OPTIONS, type CheckOptions, type Issue } from '@core/check/types'
import { issuesToCsv } from '@core/check/export'
import { createSampleDrawing } from '@core/sample/sampleDrawing'
import { extOf, parseCad } from './services/cadParser'
import { buildScene } from './canvas/scene'
import { CadViewer, type CadViewerHandle } from './components/CadViewer'
import { LayerPanel } from './components/LayerPanel'
import { IssueList, filterIssues } from './components/IssueList'
import { Inspector } from './components/Inspector'

type Opts = Omit<CheckOptions, 'layers'>
type Filter = 'all' | 'error' | 'warning'

export default function App(): React.JSX.Element {
  const [version, setVersion] = useState('')
  const [update, setUpdate] = useState<UpdateStatus>({ state: 'idle' })
  const [drawing, setDrawing] = useState<Drawing | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [dimUnchecked, setDimUnchecked] = useState(true)
  const [opts, setOpts] = useState<Opts>(DEFAULT_CHECK_OPTIONS)
  const [filter, setFilter] = useState<Filter>('all')
  const [selSegId, setSelSegId] = useState<number | null>(null)
  const [loading, setLoading] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const viewerRef = useRef<CadViewerHandle>(null)

  useEffect(() => {
    void window.cadcheck.getAppInfo().then((info) => setVersion(info.version))
    void window.cadcheck.getUpdateStatus().then(setUpdate)
    return window.cadcheck.onUpdateStatus(setUpdate)
  }, [])

  const showToast = (msg: string): void => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2000)
  }

  const loadDrawing = (d: Drawing, checkAll: boolean): void => {
    setDrawing(d)
    // 실제 도면은 모든 레이어 검사 해제 상태로 시작 → 사용자가 A-WALL 등만 고른다
    setChecked(checkAll ? new Set(d.layers.map((l) => l.name)) : new Set())
    setHidden(new Set(d.layers.filter((l) => l.off || l.frozen).map((l) => l.name)))
    setSelSegId(null)
    setError('')
  }

  const loadBytes = useCallback(async (bytes: Uint8Array, name: string) => {
    const ext = extOf(name)
    if (!ext) return setError('DWG 또는 DXF 파일만 열 수 있습니다.')
    setError('')
    setLoading(`${name} 분석 중…`)
    try {
      loadDrawing(await parseCad(bytes, ext, name), false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading('')
    }
  }, [])

  const openDialog = async (): Promise<void> => {
    try {
      const f = await window.cadcheck.openDrawing()
      if (f) await loadBytes(f.data, f.fileName)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  // 드래그&드롭
  useEffect(() => {
    const prevent = (e: DragEvent): void => e.preventDefault()
    const drop = async (e: DragEvent): Promise<void> => {
      e.preventDefault()
      const file = e.dataTransfer?.files[0]
      if (file) await loadBytes(new Uint8Array(await file.arrayBuffer()), file.name)
    }
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', drop)
    }
  }, [loadBytes])

  const scene = useMemo(() => (drawing ? buildScene(drawing) : null), [drawing])
  // 모든 레이어를 한 번에 검사 → 레이어 패널에 오류 개수 미리보기
  const fullResult = useMemo(
    () => (drawing ? runCheck(drawing, { ...opts, layers: new Set(drawing.layers.map((l) => l.name)) }) : null),
    [drawing, opts]
  )
  // 오류 목록·도면 강조·CSV 는 체크한 레이어만
  const result = useMemo(() => (fullResult ? selectLayers(fullResult, checked) : null), [fullResult, checked])
  const listed = useMemo(() => (result ? filterIssues(result.issues, filter) : []), [result, filter])
  const selectedSegment: Segment | null = (selSegId != null && scene?.segById.get(selSegId)) || null
  const selectedIssue = useMemo(
    () => (selSegId != null ? result?.issues.find((i) => i.segmentId === selSegId) ?? null : null),
    [result, selSegId]
  )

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
        const next = e.key === 'ArrowDown' ? Math.min(idx + 1, listed.length - 1) : Math.max(idx - 1, 0)
        selectIssue(listed[next === -1 ? 0 : next]!)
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
        content: issuesToCsv(result.issues, { drawingName: drawing.name, moduleMm: opts.moduleMm }),
        withBom: true
      })
      if (saved) showToast(`저장됨: ${saved}`)
    } catch (e) {
      // Electron 이 붙이는 "Error invoking remote method ...: Error:" 접두어 제거
      setError(String(e instanceof Error ? e.message : e).replace(/^.*?Error: /, ''))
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
        <Btn onClick={() => loadDrawing(createSampleDrawing(), true)}>샘플 도면</Btn>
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
            perLayer={fullResult?.perLayer}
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
                hidden={hidden}
                checked={checked}
                dimUnchecked={dimUnchecked}
                issues={result?.issues ?? []}
                selectedIssue={selectedIssue}
                selectedSegment={selectedSegment}
                onPickSegment={(seg) => setSelSegId(seg?.id ?? null)}
              />
              {selectedSegment && (
                <Inspector segment={selectedSegment} mmPerUnit={drawing.mmPerUnit} onClose={() => setSelSegId(null)} />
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
            filter={filter}
            onFilter={setFilter}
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

function Btn(props: { onClick: () => void; children: React.ReactNode; disabled?: boolean; primary?: boolean }): React.JSX.Element {
  return (
    <button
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
