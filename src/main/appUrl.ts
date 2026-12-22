import { app } from 'electron'

/**
 * 패키징된 앱은 file:// 대신 app://cadcheck/ 로 렌더러를 띄운다.
 * file:// 에서는 fetch()/Worker 로 .wasm(libredwg) 을 로드할 수 없기 때문.
 */
export const APP_SCHEME = 'app'
export const APP_HOST = 'cadcheck'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`

/** 개발 모드에서 electron-vite 가 넘겨주는 Vite dev 서버 주소 */
export const DEV_URL: string | undefined = !app.isPackaged
  ? process.env['ELECTRON_RENDERER_URL']
  : undefined

/** 우리 렌더러 페이지인지 (IPC 발신자·내비게이션 검증용) */
export function isTrustedUrl(url: string): boolean {
  return url.startsWith(`${APP_ORIGIN}/`) || (!!DEV_URL && url.startsWith(DEV_URL))
}
