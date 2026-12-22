import { DrawingBuilder, type ShapeMeta } from '../model/builder'
import type { Drawing } from '../model/types'

/**
 * 파일 없이 바로 테스트할 수 있는 내장 샘플 평면도 (단위 mm).
 * 의도적으로 넣은 오류:
 *   ① A-WALL 내벽 선 길이 3600.5          → 비정치수 (빨강)
 *   ② A-WALL 1199.99999998 (CAD 노이즈)    → 무시되어야 정상
 *   ③ A-COLM 기둥 한 변 599.97             → 비정치수 (빨강)
 *   ④ A-WALL 89.92° 로 틀어진 칸막이벽     → 미세 직교 오차 (주황)
 *   ⑤ A-WIND 창호 폭 1500.25               → 비정치수 (빨강, 5mm·10mm 모듈에서도)
 *   ⑥ A-STAIR 계단 사선(약 31°)            → 직교만 검사 옵션이 켜져 있으면 제외
 *   ⑦ A-GRID 0.03° 틀어진 통심선           → 미세 직교 오차 (주황)
 *   ⑧ A-FURN 가구 (6mm 모듈 오차)          → 5mm/10mm 모듈에서만 오류
 */
export function createSampleDrawing(): Drawing {
  const b = new DrawingBuilder()
  let h = 0x100
  const meta = (layer: string, source: ShapeMeta['source'] = 'LINE'): ShapeMeta => ({
    layer,
    source,
    handle: (h++).toString(16).toUpperCase()
  })
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number): void =>
    b.addLine(meta(layer), x1, y1, x2, y2)
  const rect = (layer: string, x: number, y: number, w: number, hgt: number): void =>
    b.addPolyline(meta(layer, 'LWPOLYLINE'), [
      { x, y }, { x: x + w, y }, { x: x + w, y: y + hgt }, { x, y: y + hgt }
    ], true)

  b.defineLayer('A-GRID', '#ff5f5f')
  b.defineLayer('A-WALL', '#ffff00')
  b.defineLayer('A-COLM', '#00ffff')
  b.defineLayer('A-DOOR', '#00ff00')
  b.defineLayer('A-WIND', '#5fafff')
  b.defineLayer('A-STAIR', '#ff00ff')
  b.defineLayer('A-FURN', '#a0a0a0')

  // ── 통심선: 7200 x 6000 그리드
  for (const x of [0, 7200, 14400]) line('A-GRID', x, -1500, x, 13500)
  for (const y of [0, 6000, 12000]) line('A-GRID', -1500, y, 15900, y)
  // ⑦ 0.03° 틀어진 보조 통심선 (길이 17400)
  {
    const len = 17400
    const a = (0.03 * Math.PI) / 180
    line('A-GRID', -1500, 3000, -1500 + len * Math.cos(a), 3000 + len * Math.sin(a))
  }

  // ── 기둥 600x600 (③ 하나만 599.97)
  for (const x of [0, 7200, 14400]) {
    for (const y of [0, 6000, 12000]) {
      const w = x === 7200 && y === 6000 ? 599.97 : 600
      rect('A-COLM', x - 300, y - 300, w, 600)
    }
  }

  // ── 외벽 (두께 200, 기둥 사이)
  const T = 200
  // 하단/상단 외벽
  for (const y of [0, 12000]) {
    for (const [x1, x2] of [[300, 6900], [7500, 14100]] as const) {
      line('A-WALL', x1, y - T / 2, x2, y - T / 2)
      line('A-WALL', x1, y + T / 2, x2, y + T / 2)
    }
  }
  // 좌/우 외벽
  for (const x of [0, 14400]) {
    for (const [y1, y2] of [[300, 5700], [6300, 11700]] as const) {
      line('A-WALL', x - T / 2, y1, x - T / 2, y2)
      line('A-WALL', x + T / 2, y1, x + T / 2, y2)
    }
  }

  // ── 내벽
  // ① 3600.5 — 오른쪽 내벽 한 줄이 0.5mm 더 길게 그려짐
  line('A-WALL', 10700, 6300, 10700, 9900)
  line('A-WALL', 10900, 6300, 10900, 9900.5)
  // ② CAD 저장 노이즈 — 정상이어야 함
  line('A-WALL', 300, 3900, 1499.99999998, 3900)
  line('A-WALL', 300, 4100, 1500.00000001, 4100)
  // ④ 89.92° 로 틀어진 칸막이벽 (길이 2400)
  {
    const len = 2400
    const a = (89.92 * Math.PI) / 180
    line('A-WALL', 4000, 6300, 4000 + len * Math.cos(a), 6300 + len * Math.sin(a))
    line('A-WALL', 4200, 6300, 4200, 8700)
  }

  // ── 문 (호는 표시만, 검사 대상 아님)
  line('A-DOOR', 1500, 3900, 1500, 3000)
  b.addArc(meta('A-DOOR', 'ARC'), 1500, 3900, 900, -Math.PI / 2, 0)

  // ── 창호 (⑤ 1500.25)
  rect('A-WIND', 2000, -100, 1800, 200)
  rect('A-WIND', 9000, 11900, 1500.25, 200)

  // ── 계단 (⑥ 사선)
  for (let i = 0; i <= 10; i++) line('A-STAIR', 8000 + i * 280, 1000, 8000 + i * 280, 2200)
  line('A-STAIR', 8000, 1000, 10800, 2700) // 약 31° 사선 — 의도된 선

  // ── 가구 (⑧ 1mm 모듈에선 정상, 5/10mm 모듈에서는 오류)
  rect('A-FURN', 1000, 7000, 1806, 900)
  b.addCircle(meta('A-FURN', 'CIRCLE'), 5000, 3000, 450)

  return b.build('내장 샘플 평면도', 'sample', 4, 0)
}
