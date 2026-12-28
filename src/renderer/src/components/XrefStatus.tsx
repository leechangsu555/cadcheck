import { useMemo, useState } from 'react'
import type { XrefInfo } from '@core/model/types'

const LABEL: Record<XrefInfo['status'], [string, string]> = {
  loaded: ['읽음', 'text-cad-ok'],
  missing: ['못 찾음', 'text-cad-error'],
  error: ['읽기 실패', 'text-cad-error'],
  unloaded: ['언로드됨', 'text-cad-muted']
}
const ORDER: XrefInfo['status'][] = ['missing', 'error', 'unloaded', 'loaded']

/** 도면 정보 줄의 외부 참조 요약. 누르면 목록이 열린다 */
export function XrefStatus({ xrefs, onAddFolder }: { xrefs: XrefInfo[]; onAddFolder: () => void }): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  // 같은 참조를 여러 도면이 쓰면 한 줄로 합친다
  const rows = useMemo(() => {
    const m = new Map<string, XrefInfo>()
    for (const x of xrefs) m.set(`${x.status}|${(x.filePath ?? `${x.host}|${x.savedPath}`).toLowerCase()}`, x)
    return [...m.values()].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name, 'ko'))
  }, [xrefs])
  if (!rows.length) return null

  const loaded = rows.filter((x) => x.status === 'loaded').length
  const bad = rows.filter((x) => x.status === 'missing' || x.status === 'error').length

  return (
    <span className="relative">
      <button
        className={`rounded px-1.5 hover:bg-cad-border ${bad ? 'text-cad-warn' : 'text-cad-ok'}`}
        onClick={() => setOpen(!open)}
      >
        외부 참조 {loaded}/{rows.length}개 읽음{bad > 0 && ` · 못 읽음 ${bad}개`} {open ? '▴' : '▾'}
      </button>
      {open && (
        <div className="absolute top-6 left-0 z-30 w-[34rem] rounded-xl border border-cad-border bg-cad-panel shadow-xl">
          {bad > 0 && (
            <div className="flex items-center gap-3 border-b border-cad-border p-3">
              <span>못 찾은 참조 도면이 들어 있는 폴더를 지정하면 하위 폴더까지 찾아 다시 읽습니다.</span>
              <button className="ml-auto shrink-0 rounded-full bg-cad-accent px-3 py-1 text-white" onClick={onAddFolder}>
                참조 폴더 지정
              </button>
            </div>
          )}
          <ul className="max-h-80 overflow-y-auto py-1">
            {rows.map((x) => (
              <li key={`${x.host}|${x.name}|${x.savedPath}`} className="flex gap-3 px-3 py-1">
                <span className={`w-14 shrink-0 ${LABEL[x.status][1]}`}>{LABEL[x.status][0]}</span>
                <span className="min-w-0">
                  <span className="text-cad-text">{x.name}</span>
                  <span className="block break-all">{x.message ?? x.filePath ?? x.savedPath}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  )
}
