import type { Issue } from './types'

/** 숫자를 소수점 n자리까지, 불필요한 0 제거 */
export function fmt(v: number, digits = 4): string {
  const s = v.toFixed(digits)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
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
    it.length ? fmt(it.length.actualMm) : '',
    it.length ? fmt(it.length.nearestMm) : '',
    it.length ? fmt(it.length.deltaMm) : '',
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
