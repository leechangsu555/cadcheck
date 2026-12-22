/**
 * 2D 아핀 변환 [a, b, c, d, e, f]
 *   x' = a*x + c*y + e
 *   y' = b*x + d*y + f
 */
export type Mat2D = readonly [number, number, number, number, number, number]

export const IDENTITY: Mat2D = [1, 0, 0, 1, 0, 0]

export function multiply(m: Mat2D, n: Mat2D): Mat2D {
  // m ∘ n  (n 을 먼저 적용한 뒤 m)
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5]
  ]
}

export const translate = (x: number, y: number): Mat2D => [1, 0, 0, 1, x, y]
export const scale = (sx: number, sy: number): Mat2D => [sx, 0, 0, sy, 0, 0]
export function rotate(rad: number): Mat2D {
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [c, s, -s, c, 0, 0]
}

export function apply(m: Mat2D, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

/** 행렬식이 음수면 좌우 반전(미러) */
export const det = (m: Mat2D): number => m[0] * m[3] - m[1] * m[2]

/** 회전+균등 스케일(+미러)만 포함되어 원이 원으로 유지되는지 */
export function isConformal(m: Mat2D, eps = 1e-9): boolean {
  const sx = Math.hypot(m[0], m[1])
  const sy = Math.hypot(m[2], m[3])
  const dot = m[0] * m[2] + m[1] * m[3]
  return Math.abs(sx - sy) <= eps * Math.max(sx, sy, 1) && Math.abs(dot) <= eps * Math.max(sx * sy, 1)
}

export const uniformScale = (m: Mat2D): number => Math.hypot(m[0], m[1])

/**
 * OCS(객체 좌표계) → WCS 변환.
 * 건축 도면에서 실제로 나오는 경우는 미러된 객체의 돌출방향 (0,0,-1) 이며, 이때 X 가 반전된다.
 * (임의 축 알고리즘: N=(0,0,-1) → Ax=(-1,0,0), Ay=(0,1,0))
 */
export function ocsMatrix(extrusion?: { x: number; y: number; z: number }): Mat2D {
  if (!extrusion) return IDENTITY
  return extrusion.z < 0 ? scale(-1, 1) : IDENTITY
}
