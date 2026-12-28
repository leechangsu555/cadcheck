import type { GapIssue } from './gap'
import type { Issue, LengthIssue } from './types'

/** 숫자를 소수점 n자리까지, 불필요한 0 제거 */
export function fmt(v: number, digits = 4): string {
  const s = v.toFixed(digits)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

/** 길이와 오차를 글자로. 오차가 아주 작으면 "+0" 으로 보이지 않게 자릿수를 늘린다 */
export function lengthText(l: LengthIssue): { actual: string; nearest: string; delta: string } {
  const { actualMm, nearestMm, deltaMm } = l
  const digits = Math.abs(deltaMm) < 0.001 ? 7 : 4
  return { actual: fmt(actualMm, digits), nearest: fmt(nearestMm), delta: (deltaMm > 0 ? '+' : '') + fmt(deltaMm, digits) }
}

/** AutoCAD 명령줄에 붙여넣으면 해당 위치로 이동하는 명령 */
export function zoomCommand(issue: Pick<Issue, 'x' | 'y'>, height = 800): string {
  return `ZOOM C ${fmt(issue.x, 3)},${fmt(issue.y, 3)} ${height}`
}

export function issueKindLabel(issue: Issue): string {
  if (issue.length && issue.skew) return '비정치수+직교오차'
  if (issue.length) return '비정치수'
  return '미세 직교 오차'
}

const csvCell = (v: string | number | undefined): string => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function gapsToCsv(
  gaps: readonly GapIssue[],
  meta: { drawingName: string; moduleMm: number; doneKeys: ReadonlySet<string> }
): string {
  const header = [
    '번호', '상태', '실제간격(mm)', '정치수(mm)', '오차(mm)', '레이어1', '레이어2', 'X', 'Y',
    '핸들1', '핸들2', '블록1', '블록2', '외부 참조 파일1', '외부 참조 파일2', 'AutoCAD 명령'
  ]
  const rows = gaps.map((g) => [
    g.id,
    meta.doneKeys.has(g.key) ? '수정완료' : '미수정',
    lengthText(g.length).actual,
    lengthText(g.length).nearest,
    lengthText(g.length).delta,
    g.layerA,
    g.layerB,
    fmt(g.x, 3),
    fmt(g.y, 3),
    g.handleA,
    g.handleB,
    g.blockA,
    g.blockB,
    g.xrefA,
    g.xrefB,
    zoomCommand(g)
  ])
  const title = `# ${meta.drawingName} / 선 사이 간격 / 기준 모듈 ${meta.moduleMm}mm / ${gaps.length}건`
  return [title, ...[header, ...rows].map((r) => r.map(csvCell).join(','))].join('\r\n')
}

export function issuesToCsv(
  issues: Issue[],
  meta: { drawingName: string; moduleMm: number; doneIds: ReadonlySet<number> }
): string {
  const header = [
    '번호', '상태', '종류', '레이어', '실제길이(mm)', '정치수(mm)', '오차(mm)',
    '각도(°)', '직교편차(°)', '직교어긋남(mm)', 'X', 'Y', '핸들', '블록', '외부 참조 파일', 'AutoCAD 명령'
  ]
  const rows = issues.map((it) => [
    it.id,
    meta.doneIds.has(it.segmentId) ? '수정완료' : '미수정',
    issueKindLabel(it),
    it.layer,
    it.length ? lengthText(it.length).actual : '',
    it.length ? lengthText(it.length).nearest : '',
    it.length ? lengthText(it.length).delta : '',
    it.skew ? fmt(it.skew.angleDeg) : '',
    it.skew ? fmt(it.skew.deviationDeg) : '',
    it.skew ? fmt(it.skew.offsetMm) : '',
    fmt(it.x, 3),
    fmt(it.y, 3),
    it.handle,
    it.blockPath ?? '',
    it.xref ?? '',
    zoomCommand(it)
  ])
  const title = `# ${meta.drawingName} / 기준 모듈 ${meta.moduleMm}mm / ${issues.length}건`
  return [title, header, ...rows].map((r) => (Array.isArray(r) ? r.map(csvCell).join(',') : r)).join('\r\n')
}
