import type { Drawing, Segment } from '../model/types'
import type { CheckOptions, CheckResult, Issue, LayerCheckSummary, LengthIssue, SkewIssue } from './types'

const RAD2DEG = 180 / Math.PI

export interface SegmentAnalysis {
  lengthMm: number
  /** 0 이상 180 미만 */
  angleDeg: number
  /** 가장 가까운 0/90/180° 축에서 벗어난 각 (부호 있음, -45~45) */
  deviationDeg: number
  /** 끝점이 그 축에서 벗어난 거리 (mm) */
  offsetMm: number
  axis: 'H' | 'V'
}

export function analyzeSegment(s: Segment, mmPerUnit: number): SegmentAnalysis {
  const dx = (s.x2 - s.x1) * mmPerUnit
  const dy = (s.y2 - s.y1) * mmPerUnit
  const lengthMm = Math.hypot(dx, dy)
  let angleDeg = Math.atan2(dy, dx) * RAD2DEG
  if (angleDeg < 0) angleDeg += 180
  if (angleDeg >= 180) angleDeg -= 180
  const nearestAxis = Math.round(angleDeg / 90) * 90 // 0, 90, 180
  const deviationDeg = angleDeg - nearestAxis
  const axis: 'H' | 'V' = nearestAxis === 90 ? 'V' : 'H'
  // 수평축이면 |dy|, 수직축이면 |dx| 가 벗어난 거리
  const offsetMm = axis === 'H' ? Math.abs(dy) : Math.abs(dx)
  return { lengthMm, angleDeg, deviationDeg, offsetMm, axis }
}

/** 길이가 모듈의 배수인지. 노이즈 허용치는 길이에 비례해 조금 커진다 (큰 좌표의 double 오차 대비) */
export function checkLength(lengthMm: number, moduleMm: number, noiseMm: number): LengthIssue | null {
  if (moduleMm <= 0) return null
  // 가장 가까운 배수. 정확히 중간(3600.5 → 3600/3601)이면 작은 쪽을 정치수로 본다
  const lower = Math.floor(lengthMm / moduleMm) * moduleMm
  const upper = lower + moduleMm
  const nearestMm = lengthMm - lower <= upper - lengthMm ? lower : upper
  const deltaMm = lengthMm - nearestMm
  const tol = Math.max(noiseMm, lengthMm * 1e-12)
  return Math.abs(deltaMm) > tol ? { actualMm: lengthMm, nearestMm, deltaMm } : null
}

/**
 * 정치수 / 미세 직교 오차 검사.
 * - 선택한 레이어의 검사 가능한 직선만 대상
 * - 직교 판정은 각도가 아니라 "끝점이 축에서 벗어난 거리"로 노이즈를 거른다
 *   (10m 선의 0.001° 는 0.17mm 차이 → 실제 작도 오차로 잡아야 함)
 */
export function runCheck(drawing: Drawing, opts: CheckOptions): CheckResult {
  const t0 = performance.now()
  const issues: Issue[] = []
  const perLayer: Record<string, LayerCheckSummary> = {}
  let checkedCount = 0
  let skippedDiagonal = 0
  let nextId = 1

  for (const name of opts.layers) perLayer[name] = { checked: 0, errors: 0, warnings: 0, skippedDiagonal: 0 }

  for (const s of drawing.segments) {
    if (!s.checkable || !opts.layers.has(s.layer)) continue
    const a = analyzeSegment(s, drawing.mmPerUnit)
    if (a.lengthMm < opts.minLengthMm) continue

    const absDev = Math.abs(a.deviationDeg)
    const isExactOrtho = a.offsetMm <= opts.noiseMm
    const isSkewed = !isExactOrtho && absDev <= opts.skewMaxDeg
    const isDiagonal = !isExactOrtho && !isSkewed

    const summary = (perLayer[s.layer] ??= { checked: 0, errors: 0, warnings: 0, skippedDiagonal: 0 })
    if (isDiagonal && opts.orthoOnly) {
      skippedDiagonal++
      summary.skippedDiagonal++
      continue
    }

    summary.checked++
    checkedCount++

    const length = checkLength(a.lengthMm, opts.moduleMm, opts.noiseMm) ?? undefined
    const skew: SkewIssue | undefined = isSkewed
      ? { angleDeg: a.angleDeg, deviationDeg: a.deviationDeg, offsetMm: a.offsetMm, axis: a.axis }
      : undefined

    if (!length && !skew) continue

    const severity = length ? 'error' : 'warning'
    if (severity === 'error') summary.errors++
    else summary.warnings++

    issues.push({
      id: nextId++,
      segmentId: s.id,
      layer: s.layer,
      handle: s.handle,
      blockPath: s.blockPath,
      xref: s.xref,
      severity,
      length,
      skew,
      x: (s.x1 + s.x2) / 2,
      y: (s.y1 + s.y2) / 2,
      sizeUnits: Math.hypot(s.x2 - s.x1, s.y2 - s.y1)
    })
  }

  // 오류(빨강) 먼저, 그다음 레이어 → 위치 순
  issues.sort(
    (p, q) =>
      (p.severity === q.severity ? 0 : p.severity === 'error' ? -1 : 1) ||
      p.layer.localeCompare(q.layer) ||
      q.y - p.y ||
      p.x - q.x
  )
  issues.forEach((it, i) => (it.id = i + 1))

  return { issues, checkedCount, skippedDiagonal, perLayer, elapsedMs: Math.round(performance.now() - t0) }
}
