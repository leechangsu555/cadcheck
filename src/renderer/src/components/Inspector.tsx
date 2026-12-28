import { analyzeSegment } from '@core/check/engine'
import { fmt } from '@core/check/export'
import type { Segment } from '@core/model/types'

interface Props {
  segment: Segment
  mmPerUnit: number
  /** 오류로 잡힌 선일 때만 수정완료 버튼을 보여준다 */
  isIssue: boolean
  done: boolean
  onToggleDone: () => void
  onClose: () => void
}

/** 캔버스 좌측 하단: 클릭한 선의 정밀 정보 */
export function Inspector({ segment, mmPerUnit, isIssue, done, onToggleDone, onClose }: Props): React.JSX.Element {
  const line = segment.full ?? segment
  const a = analyzeSegment(line, mmPerUnit)
  const rows: [string, string][] = [
    ['길이', `${a.lengthMm.toFixed(4)} mm`],
    ['각도', `${a.angleDeg.toFixed(4)}°`],
    ['레이어', segment.layer],
    ['종류', segment.source + (segment.segIndex != null ? ` (구간 ${segment.segIndex + 1})` : '')],
    ['시작점', `${fmt(line.x1, 4)}, ${fmt(line.y1, 4)}`],
    ['끝점', `${fmt(line.x2, 4)}, ${fmt(line.y2, 4)}`],
    ['핸들', segment.handle]
  ]
  if (segment.blockPath) rows.push(['블록', segment.blockPath])
  if (segment.xref) rows.push(['참조파일', segment.xref])
  if (segment.full) rows.push(['XCLIP', '일부만 보임 — 길이는 원래 선 기준'])
  if (!segment.checkable) rows.push(['비고', '곡선 근사선 — 검사 제외'])

  return (
    <div className="absolute bottom-2 left-2 w-72 rounded-xl border border-cad-border bg-cad-panel p-3 text-xs shadow-lg">
      <div className="mb-1 flex items-center">
        <span className="font-semibold text-cad-accent">선택한 객체</span>
        {done && <span className="ml-2 rounded bg-cad-ok px-1.5 text-white">수정완료</span>}
        <button className="ml-auto px-1 text-cad-muted hover:text-cad-text" onClick={onClose} title="닫기 (Esc)">✕</button>
      </div>
      <table className="w-full">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td className="w-16 py-0.5 align-top text-cad-muted">{k}</td>
              <td className="py-0.5 font-mono break-all">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {segment.xref && <p className="mt-1 text-cad-warn">외부 참조 도면의 선입니다. 위 참조파일을 열어 수정하세요.</p>}
      {isIssue && (
        <button
          onClick={onToggleDone}
          className={`mt-2 w-full rounded-full py-1.5 text-sm font-semibold ${
            done ? 'border border-cad-border text-cad-muted hover:bg-cad-panel-2' : 'bg-cad-ok text-white hover:brightness-110'
          }`}
        >
          {done ? '수정완료 취소' : '✓ 수정완료'}
        </button>
      )}
    </div>
  )
}
