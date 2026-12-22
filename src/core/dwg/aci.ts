/** AutoCAD Color Index(ACI) → #rrggbb (화면 표시용 근사) */

const BASE: Record<number, string> = {
  1: '#ff0000',
  2: '#ffff00',
  3: '#00ff00',
  4: '#00ffff',
  5: '#0000ff',
  6: '#ff00ff',
  7: '#ffffff', // 다크 배경에서는 흰색
  8: '#808080',
  9: '#c0c0c0'
}

const hex = (v: number): string => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')

function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number): number => {
    const k = (n + h / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return `#${hex(f(5) * 255)}${hex(f(3) * 255)}${hex(f(1) * 255)}`
}

export function aciToHex(index: number | undefined): string {
  if (index == null) return '#ffffff'
  const i = Math.abs(index) // 음수 = 꺼진 레이어
  if (BASE[i]) return BASE[i]
  if (i >= 10 && i <= 249) {
    // 10 단위로 색상(15° 간격), 짝수=진한색 / 홀수=연한색, 끝자리로 밝기 단계
    const hue = (Math.floor(i / 10) - 1) * 15
    const d = i % 10
    const value = [1, 1, 0.8, 0.8, 0.6, 0.6, 0.5, 0.5, 0.3, 0.3][d]!
    const sat = d % 2 === 0 ? 1 : 0.5
    return hsvToHex(hue, sat, value)
  }
  if (i >= 250 && i <= 255) {
    const g = [51, 80, 105, 130, 190, 255][i - 250]!
    return `#${hex(g)}${hex(g)}${hex(g)}`
  }
  return '#ffffff'
}

/** 24비트 트루컬러(0xRRGGBB) → #rrggbb */
export const trueColorToHex = (c: number): string => `#${(c & 0xffffff).toString(16).padStart(6, '0')}`
