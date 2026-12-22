import type { CheckResult } from './types'

/**
 * 전체 레이어를 검사한 결과에서 선택한 레이어만 골라낸 결과.
 * - 레이어 패널: 전체 결과의 perLayer 로 모든 레이어의 오류 개수를 미리 보여준다
 * - 오류 목록/도면 강조: 체크한 레이어의 오류만 보여준다
 */
export function selectLayers(full: CheckResult, layers: ReadonlySet<string>): CheckResult {
  // 목록 번호가 1, 2, 3… 으로 이어지도록 다시 매긴다 (선택 상태는 segmentId 로 유지)
  const issues = full.issues.filter((i) => layers.has(i.layer)).map((i, idx) => ({ ...i, id: idx + 1 }))
  let checkedCount = 0
  let skippedDiagonal = 0
  for (const name of layers) {
    const s = full.perLayer[name]
    if (!s) continue
    checkedCount += s.checked
    skippedDiagonal += s.skippedDiagonal
  }
  return { ...full, issues, checkedCount, skippedDiagonal }
}
