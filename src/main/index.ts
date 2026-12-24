import { app, BrowserWindow, net, protocol, session, shell } from 'electron'
import { extname, join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { APP_HOST, APP_ORIGIN, APP_SCHEME, DEV_URL, isTrustedUrl } from './appUrl'
import { registerIpcHandlers } from './ipc'
import { initAutoUpdater } from './updater'

const RENDERER_DIR = join(__dirname, '../renderer')

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
])

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
}

// 외부 네트워크 요청 차단(connect-src 'self') — 도면은 절대 밖으로 나가지 않는다.
const cspWith = (scriptSrc: string): string =>
  [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ')

const CSP = cspWith("'self' 'wasm-unsafe-eval'")
/**
 * DWG 파싱 워커 전용. libredwg 의 Embind 연결 코드가 new Function() 을 쓰기 때문에
 * 'unsafe-eval' 이 필요하다. 워커는 자기 스크립트 응답의 CSP 를 따르므로 화면(메인 페이지)은 엄격하게 유지된다.
 */
const WORKER_CSP = cspWith("'self' 'wasm-unsafe-eval' 'unsafe-eval'")
const isWorkerScript = (filePath: string): boolean => /[\\/]dwg\.worker[^\\/]*\.js$/.test(filePath)

function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const { host, pathname } = new URL(request.url)
    if (host !== APP_HOST) return new Response('Not found', { status: 404 })

    const relPath = decodeURIComponent(pathname === '/' ? '/index.html' : pathname)
    const filePath = normalize(join(RENDERER_DIR, relPath))
    if (!filePath.startsWith(RENDERER_DIR + sep)) {
      return new Response('Forbidden', { status: 403 })
    }

    try {
      const res = await net.fetch(pathToFileURL(filePath).toString())
      const headers = new Headers(res.headers)
      headers.set('Content-Type', MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream')
      headers.set('Content-Security-Policy', isWorkerScript(filePath) ? WORKER_CSP : CSP)
      headers.set('X-Content-Type-Options', 'nosniff')
      return new Response(res.body, { status: res.status, headers })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

let mainWindow: BrowserWindow | null = null
const getMainWindow = (): BrowserWindow | null => mainWindow

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#1e1e1e',
    // 설치된 앱은 exe 에 들어 있는 아이콘을 쓴다. 개발 실행 때만 파일에서 읽는다
    ...(app.isPackaged ? {} : { icon: join(__dirname, '../../build/icon.ico') }),
    title: `CADCheck v${app.getVersion()}`,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('page-title-updated', (e) => e.preventDefault())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // 새 창 금지, https 링크만 기본 브라우저로
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // 파일을 창 밖 영역에 떨어뜨렸을 때 file:// 로 이동하는 것 방지 (드롭은 렌더러가 처리)
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!isTrustedUrl(url)) e.preventDefault()
  })

  if (DEV_URL) {
    void mainWindow.loadURL(DEV_URL)
  } else {
    void mainWindow.loadURL(`${APP_ORIGIN}/index.html`)
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    // 카메라/마이크/알림 등 모든 권한 요청 거부
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => callback(false))

    registerAppProtocol()
    registerIpcHandlers(getMainWindow)
    initAutoUpdater(getMainWindow)
    createWindow()
  })

  app.on('window-all-closed', () => app.quit())
}
