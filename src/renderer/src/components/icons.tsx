/** 얇은 선 아이콘. 회색 선 + 파란 포인트 */
const Icon = (p: { size?: number; children: React.ReactNode }): React.JSX.Element => (
  <svg
    width={p.size ?? 16}
    height={p.size ?? 16}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    {p.children}
  </svg>
)
const BLUE = 'var(--color-cad-accent)'

/** 앱 아이콘(build/icon.svg)과 같은 C + 체크 모양 */
export const Logo = ({ size }: { size: number }): React.JSX.Element => (
  <svg width={size} height={size} viewBox="86 86 340 340" fill="none" stroke="currentColor" aria-hidden>
    <path d="M300.5 133.8A130 130 0 1 0 352.6 343.0" strokeWidth="68" />
    <path d="M206 244L254 292L400 146" strokeWidth="46" />
  </svg>
)

export const FolderIcon = (): React.JSX.Element => (
  <Icon><path d="M3 19V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v2M3 19l3-9h16l-3 9z" /></Icon>
)
export const EyeIcon = (): React.JSX.Element => (
  <Icon><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></Icon>
)
export const EyeOffIcon = (): React.JSX.Element => (
  <Icon><path d="M3 10.5c2 3 5.200 5 9 5s7-2 9-5M6 14l-1.800 2.500M12 15.500V19M18 14l1.800 2.500" /></Icon>
)

export const LengthIcon = (): React.JSX.Element => (
  <Icon size={36}><path d="M3 16h18" /><g stroke={BLUE}><path d="M3 6v5M21 6v5M3 8.500h18M6 6.500l-3 2 3 2M18 6.500l3 2-3 2" /></g></Icon>
)
export const SkewIcon = (): React.JSX.Element => (
  <Icon size={36}><path d="M4 4v16h16" /><g stroke={BLUE}><path d="M4 20L7.500 4M4 11a9 9 0 0 1 2 .3" /></g></Icon>
)
export const GapIcon = (): React.JSX.Element => (
  <Icon size={36}><path d="M3 4h3v16H3zM18 4h3v16h-3z" /><path stroke={BLUE} d="M6 12h12M9 10l-3 2 3 2M15 10l3 2-3 2" /></Icon>
)
