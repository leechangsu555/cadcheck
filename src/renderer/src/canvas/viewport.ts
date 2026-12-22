import type { Bounds } from '@core/model/types'

/**
 * 도면 좌표(Y 위쪽) ↔ 화면 좌표(Y 아래쪽) 변환.
 *   sx = (x - cx) * scale + w/2
 *   sy = h/2 - (y - cy) * scale
 */
export class Viewport {
  /** 화면 중앙에 오는 도면 좌표 */
  cx = 0
  cy = 0
  /** 도면 1단위 = scale 픽셀 */
  scale = 1
  width = 1
  height = 1

  resize(width: number, height: number): void {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
  }

  toScreenX(x: number): number {
    return (x - this.cx) * this.scale + this.width / 2
  }

  toScreenY(y: number): number {
    return this.height / 2 - (y - this.cy) * this.scale
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.width / 2) / this.scale + this.cx, (this.height / 2 - sy) / this.scale + this.cy]
  }

  /** 현재 화면에 보이는 도면 영역 */
  visibleBounds(): Bounds {
    const [minX, maxY] = this.toWorld(0, 0)
    const [maxX, minY] = this.toWorld(this.width, this.height)
    return { minX, minY, maxX, maxY }
  }

  /** 영역 전체가 화면에 들어오도록 (여백 비율 margin) */
  fit(b: Bounds, margin = 0.05): void {
    const w = Math.max(b.maxX - b.minX, 1e-9)
    const h = Math.max(b.maxY - b.minY, 1e-9)
    this.cx = (b.minX + b.maxX) / 2
    this.cy = (b.minY + b.maxY) / 2
    this.scale = Math.min(this.width / w, this.height / h) * (1 - margin * 2)
  }

  /** 화면의 (sx, sy) 지점을 고정한 채 확대/축소 */
  zoomAt(sx: number, sy: number, factor: number): void {
    const [wx, wy] = this.toWorld(sx, sy)
    this.scale = Math.min(Math.max(this.scale * factor, 1e-9), 1e6)
    const [nx, ny] = this.toWorld(sx, sy)
    this.cx += wx - nx
    this.cy += wy - ny
  }

  panBy(dxPx: number, dyPx: number): void {
    this.cx -= dxPx / this.scale
    this.cy += dyPx / this.scale
  }
}
