export interface CheckOptions {
  /** 기준 모듈 (mm). 1, 5, 10 등 */
  moduleMm: number
  /**
   * 부동소수점 노이즈 허용치 (mm).
   * 1200 이 1199.99999998 로 저장되는 수준(~1e-8)은 무시하고, 이보다 큰 차이만 오류로 본다.
   */
  noiseMm: number
  /** true 면 수평/수직(및 미세하게 틀어진) 선만 길이 검사 — 사선 계단·벽 오탐 방지 */
  orthoOnly: boolean
  /** 이 각도(°) 이하로 수평/수직에서 벗어난 선을 "미세 직교 오차"로 분류. 그보다 크면 의도된 사선 */
  skewMaxDeg: number
  /** 이 길이(mm) 미만의 선은 검사 제외 (0 길이 선, 아주 짧은 잔선 등) */
  minLengthMm: number
  /** 검사할 레이어 이름 */
  layers: ReadonlySet<string>
}

export const DEFAULT_CHECK_OPTIONS: Omit<CheckOptions, 'layers'> = {
  moduleMm: 1,
  noiseMm: 1e-5,
  orthoOnly: true,
  skewMaxDeg: 1,
  minLengthMm: 0.5
}

export type Severity = 'error' | 'warning'

export interface LengthIssue {
  /** 실제 길이 (mm) */
  actualMm: number
  /** 가장 가까운 정치수 (mm) */
  nearestMm: number
  /** actual - nearest (mm) */
  deltaMm: number
}

export interface SkewIssue {
  /** 선의 각도 (0~180°) */
  angleDeg: number
  /** 가장 가까운 수평/수직(0°/90°/180°)에서 벗어난 각도 (부호 있음) */
  deviationDeg: number
  /** 끝점이 수평/수직에서 벗어난 거리 (mm) — 실무에서 더 직관적인 값 */
  offsetMm: number
  /** 의도했을 축 */
  axis: 'H' | 'V'
}

export interface Issue {
  id: number
  segmentId: number
  layer: string
  handle: string
  blockPath?: string
  /** 외부 참조 안의 선이면 그 파일 이름 */
  xref?: string
  /** error = 비정치수(빨강), warning = 미세 직교 오차만(주황) */
  severity: Severity
  length?: LengthIssue
  skew?: SkewIssue
  /** 선분 중점 (도면 좌표) — 줌 이동용 */
  x: number
  y: number
  /** 선분 길이 (도면 단위) — 줌 배율 계산용 */
  sizeUnits: number
}

export interface LayerCheckSummary {
  checked: number
  errors: number
  warnings: number
  /** 직교선만 검사 옵션 때문에 건너뛴 사선 수 */
  skippedDiagonal: number
}

export interface CheckResult {
  issues: Issue[]
  /** 오류가 너무 많아 issues 에 일부만 담았으면 true (perLayer 개수는 항상 정확) */
  truncated: boolean
  /** 검사한 선분 수 */
  checkedCount: number
  /** 직교만 검사 옵션 때문에 건너뛴 사선 수 */
  skippedDiagonal: number
  perLayer: Record<string, LayerCheckSummary>
  elapsedMs: number
}
