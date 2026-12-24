import { CHECKABLE } from '../model/geometry'
import type { Drawing, Segment } from '../model/types'
import type { CheckOptions, CheckResult, Issue, LayerCheckSummary, LengthIssue, Severity, SkewIssue } from './types'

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

export function analyzeSegment(s: Pick<Segment, 'x1' | 'y1' | 'x2' | 'y2'>, mmPerUnit: number): SegmentAnalysis {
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

/** 오류 목록에 담는 최대 개수 (종류별) */
export const MAX_ISSUES = 150_000

type Judgement =
  | { kind: 'skip' }
  | { kind: 'diagonal' }
  | { kind: 'ok' }
  | { kind: 'issue'; severity: Severity; length?: LengthIssue; skew?: SkewIssue }

const SKIP: Judgement = { kind: 'skip' }
const DIAGONAL: Judgement = { kind: 'diagonal' }
const OK: Judgement = { kind: 'ok' }

type Rules = Omit<CheckOptions, 'layers'>
type Coords = Pick<Segment, 'x1' | 'y1' | 'x2' | 'y2'>

/**
 * 선 하나를 판정한다.
 * 직교 판정은 각도가 아니라 "끝점이 축에서 벗어난 거리"로 노이즈를 거른다
 * (10m 선의 0.001° 는 0.17mm 차이 → 실제 작도 오차로 잡아야 함)
 */
export function judgeSegment(s: Coords, mmPerUnit: number, opts: Rules): Judgement {
  const a = analyzeSegment(s, mmPerUnit)
  if (a.lengthMm < opts.minLengthMm) return SKIP
  const isExactOrtho = a.offsetMm <= opts.noiseMm
  const isSkewed = !isExactOrtho && Math.abs(a.deviationDeg) <= opts.skewMaxDeg
  if (!isExactOrtho && !isSkewed && opts.orthoOnly) return DIAGONAL

  const length = checkLength(a.lengthMm, opts.moduleMm, opts.noiseMm) ?? undefined
  if (!length && !isSkewed) return OK
  const skew: SkewIssue | undefined = isSkewed
    ? { angleDeg: a.angleDeg, deviationDeg: a.deviationDeg, offsetMm: a.offsetMm, axis: a.axis }
    : undefined
  return { kind: 'issue', severity: length ? 'error' : 'warning', length, skew }
}

/**
 * 정치수 / 미세 직교 오차 검사. 선택한 레이어의 검사 가능한 직선만 대상.
 * countOnly 면 레이어별 개수만 센다 (모든 레이어 미리보기용 — 오류 객체를 만들지 않아 메모리를 쓰지 않음).
 */
export function runCheck(drawing: Drawing, opts: CheckOptions, countOnly = false): CheckResult {
  const t0 = performance.now()
  const { segments: g, strings } = drawing
  const perLayer: Record<string, LayerCheckSummary> = {}
  const summaries: (LayerCheckSummary | undefined)[] = new Array(strings.length)
  for (const name of opts.layers) {
    perLayer[name] = { checked: 0, errors: 0, warnings: 0, skippedDiagonal: 0 }
  }
  strings.forEach((name, i) => (summaries[i] = Object.hasOwn(perLayer, name) ? perLayer[name] : undefined))

  const errors: Issue[] = []
  const warnings: Issue[] = []
  let truncated = false
  const p = { x1: 0, y1: 0, x2: 0, y2: 0 }
  const q = { ...p }
  const { id: clipId, full } = g.clipped
  let k = 0

  for (let i = 0; i < g.count; i++) {
    const summary = summaries[g.layer[i]!]
    if (!summary || (g.flags[i]! & CHECKABLE) === 0) continue
    const o = i * 4
    p.x1 = g.xy[o]!
    p.y1 = g.xy[o + 1]!
    p.x2 = g.xy[o + 2]!
    p.y2 = g.xy[o + 3]!
    // XCLIP 으로 잘린 선은 보이는 길이가 아니라 원래 선으로 판정한다
    while (k < clipId.length && clipId[k]! < i) k++
    const isClipped = clipId[k] === i
    if (isClipped) {
      q.x1 = full[k * 4]!
      q.y1 = full[k * 4 + 1]!
      q.x2 = full[k * 4 + 2]!
      q.y2 = full[k * 4 + 3]!
    }
    const j = judgeSegment(isClipped ? q : p, drawing.mmPerUnit, opts)
    if (j.kind === 'skip') continue
    if (j.kind === 'diagonal') {
      summary.skippedDiagonal++
      continue
    }
    summary.checked++
    if (j.kind === 'ok') continue
    if (j.severity === 'error') summary.errors++
    else summary.warnings++
    if (countOnly) continue

    const list = j.severity === 'error' ? errors : warnings
    if (list.length >= MAX_ISSUES) {
      truncated = true
      continue
    }
    list.push({
      id: 0,
      segmentId: i,
      layer: strings[g.layer[i]!]!,
      handle: strings[g.handle[i]!]!,
      blockPath: strings[g.block[i]!] || undefined,
      xref: strings[g.xref[i]!] || undefined,
      severity: j.severity,
      length: j.length,
      skew: j.skew,
      x: (p.x1 + p.x2) / 2,
      y: (p.y1 + p.y2) / 2,
      sizeUnits: Math.hypot(p.x2 - p.x1, p.y2 - p.y1)
    })
  }

  // 오류(빨강) 먼저, 그다음 레이어 → 위치 순
  const rank = new Map([...opts.layers].sort((a, b) => a.localeCompare(b)).map((n, i) => [n, i]))
  const order = (a: Issue, b: Issue): number => rank.get(a.layer)! - rank.get(b.layer)! || b.y - a.y || a.x - b.x
  const issues = errors.sort(order).concat(warnings.sort(order))
  issues.forEach((it, i) => (it.id = i + 1))

  let checkedCount = 0
  let skippedDiagonal = 0
  for (const s of Object.values(perLayer)) {
    checkedCount += s.checked
    skippedDiagonal += s.skippedDiagonal
  }
  return { issues, truncated, checkedCount, skippedDiagonal, perLayer, elapsedMs: Math.round(performance.now() - t0) }
}
