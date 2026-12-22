import { analyzeSegment } from '@core/check/engine'
import { fmt } from '@core/check/export'
import type { Segment } from '@core/model/types'

/** 캔버스 좌측 하단: 클릭한 선의 정밀 정보 */
export function Inspector({ segment, mmPerUnit, onClose }: { segment: Segment; mmPerUnit: number; onClose: () => void }): React.JSX.Element {
  const a = analyzeSegment(segment, mmPerUnit)
  const rows: [string, string][] = [
    ['길이', `${a.lengthMm.toFixed(4)} mm`],
    ['각도', `${a.angleDeg.toFixed(4)}°`],
    ['레이어', segment.layer],
    ['종류', segment.source + (segment.segIndex != null ? ` (구간 ${segment.segIndex + 1})` : '')],
    ['시작점', `${fmt(segment.x1, 4)}, ${fmt(segment.y1, 4)}`],
    ['끝점', `${fmt(segment.x2, 4)}, ${fmt(segment.y2, 4)}`],
    ['핸들', segment.handle]
  ]
  if (segment.blockPath) rows.push(['블록', segment.blockPath])
  if (!segment.checkable) rows.push(['비고', '곡선 근사선 — 검사 제외'])

  return (
    <div className="absolute bottom-2 left-2 w-72 rounded border border-cad-accent/60 bg-black/80 p-3 text-xs shadow-lg">
      <div className="mb-1 flex items-center">
        <span className="font-semibold text-cad-accent">선택한 객체</span>
        <button className="ml-auto px-1 text-cad-muted hover:text-white" onClick={onClose} title="닫기 (Esc)">✕</button>
      </div>
      <table className="w-full">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td className="w-14 py-0.5 align-top text-cad-muted">{k}</td>
              <td className="py-0.5 font-mono break-all">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
