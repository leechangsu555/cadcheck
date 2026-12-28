/** 도면 영역의 배경과 표시 색 */
export type CanvasTheme = 'light' | 'dark'

export interface CanvasColors {
  background: string
  error: string
  warning: string
  /** 선 사이 간격 오류 — 도면 레이어에 드문 자홍색이라 선 오류(빨강)·벽체 선과 구분된다 */
  gap: string
  selected: string
  done: string
  /** 끝점 표시 */
  point: string
  calloutBg: string
  calloutText: string
  calloutMuted: string
}

export const CANVAS_COLORS: Record<CanvasTheme, CanvasColors> = {
  light: {
    background: '#ffffff', error: '#e5231b', warning: '#e07b00', gap: '#d400c4', selected: '#1a6fe8', done: '#1a9a45', point: '#17191c',
    calloutBg: 'rgba(255, 255, 255, 0.96)', calloutText: '#17191c', calloutMuted: '#667085'
  },
  dark: {
    background: '#1b1f24', error: '#ff3b3b', warning: '#ff9f1c', gap: '#ff4dff', selected: '#3794ff', done: '#3fb950', point: '#ffffff',
    calloutBg: 'rgba(20, 22, 26, 0.92)', calloutText: '#ffffff', calloutMuted: '#9aa0a6'
  }
}

/** 도면 위에 겹쳐 놓는 안내·좌표 글자의 스타일 */
export const OVERLAY: Record<CanvasTheme, string> = {
  light: 'border border-cad-border bg-white/90 text-cad-muted',
  dark: 'bg-black/50 text-[#a9b0b8]'
}

/** 흰 배경에서 이 밝기(상대 휘도)보다 밝은 색은 어둡게 낮춘다 */
const MAX_LUMINANCE = 0.3
const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

/**
 * 도면의 레이어 색 → 화면에 그릴 색.
 * CAD 색은 검은 배경 기준이라 흰 배경에서는 노랑·하늘·흰색이 보이지 않는다.
 * 흰색은 AutoCAD 처럼 검정으로, 나머지 밝은 색은 색상을 유지한 채 어둡게 바꾼다.
 */
export function layerColor(hex: string, theme: CanvasTheme): string {
  if (theme === 'dark') return hex
  const rgb = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255))
  const lum = 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!
  if (lum > 0.95) return '#17191c'
  if (!(lum > MAX_LUMINANCE)) return hex
  const out = rgb.map((v) => Math.round(toSrgb((v * MAX_LUMINANCE) / lum) * 255).toString(16).padStart(2, '0'))
  return `#${out.join('')}`
}
