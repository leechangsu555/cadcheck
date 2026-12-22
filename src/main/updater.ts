import { app, ipcMain, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import { IPC, type UpdateStatus } from '@shared/ipc'

const FIRST_CHECK_DELAY_MS = 3_000
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000 // 6시간마다 재확인

/**
 * GitHub Releases 기반 자동 업데이트.
 * 흐름: 시작 3초 후 확인 → 새 버전이면 백그라운드 다운로드 → 렌더러에 'downloaded' 알림
 *      → 사용자가 [재시작하여 업데이트] 클릭 시 즉시 설치, 아니면 앱 종료 시 자동 설치.
 */
export function initAutoUpdater(getWindow: () => BrowserWindow | null): void {
  const enabled = app.isPackaged
  let status: UpdateStatus = enabled ? { state: 'idle' } : { state: 'disabled' }

  const send = (next: UpdateStatus): void => {
    status = next
    getWindow()?.webContents.send(IPC.updateStatus, next)
  }

  const check = async (): Promise<void> => {
    if (!enabled) return send({ state: 'disabled' })
    if (status.state === 'downloading' || status.state === 'downloaded') return
    try {
      await autoUpdater.checkForUpdates()
    } catch (err) {
      send({ state: 'error', message: err instanceof Error ? err.message : String(err) })
    }
  }

  ipcMain.handle(IPC.updateGetStatus, () => status)
  ipcMain.handle(IPC.updateCheck, () => check())
  ipcMain.handle(IPC.updateInstall, () => {
    if (status.state !== 'downloaded') return
    // isSilent=true(원클릭 NSIS), isForceRunAfter=true(설치 후 재실행)
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
  })

  if (!enabled) return

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => send({ state: 'checking' }))
  autoUpdater.on('update-available', (info) => send({ state: 'available', version: info.version }))
  autoUpdater.on('update-not-available', () => send({ state: 'not-available' }))
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => send({ state: 'downloaded', version: info.version }))
  autoUpdater.on('error', (err) => send({ state: 'error', message: err?.message ?? String(err) }))

  setTimeout(() => void check(), FIRST_CHECK_DELAY_MS)
  setInterval(() => void check(), CHECK_INTERVAL_MS)
}
