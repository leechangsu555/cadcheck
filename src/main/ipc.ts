import {
  app,
  clipboard,
  dialog,
  ipcMain,
  type BrowserWindow,
  type IpcMainInvokeEvent,
  type OpenDialogOptions,
  type SaveDialogOptions
} from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import {
  IPC,
  MAX_DRAWING_BYTES,
  type AppInfo,
  type DrawingExt,
  type OpenedFile,
  type SaveTextOptions
} from '@shared/ipc'
import { isTrustedUrl } from './appUrl'
import { checkExportPath } from './exportGuard'
import { indexFolder, resolveXref } from './xrefResolver'

/** 이번 실행에서 연 도면(외부 참조 포함). 다시 읽기·참조 찾기는 이 목록의 도면에만 허용한다 */
const openedPaths = new Set<string>()
/** 사용자가 지정한 외부 참조 폴더의 파일 목록 (나중에 지정한 폴더가 우선) */
const xrefFolders: Map<string, string[]>[] = []

function assertOpened(filePath: string): void {
  if (!openedPaths.has(String(filePath).toLowerCase())) throw new Error('먼저 연 도면만 다시 읽을 수 있습니다.')
}

/** 우리 렌더러가 보낸 요청인지 확인 (임의 페이지에서의 IPC 호출 차단) */
function assertTrusted(event: IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url ?? ''
  if (!isTrustedUrl(url)) throw new Error(`Untrusted IPC sender: ${url}`)
}

async function readDrawingFile(filePath: string): Promise<OpenedFile> {
  const ext = extname(filePath).slice(1).toLowerCase()
  if (ext !== 'dwg' && ext !== 'dxf') throw new Error('DWG 또는 DXF 파일만 열 수 있습니다.')

  const { size } = await stat(filePath)
  if (size > MAX_DRAWING_BYTES) {
    throw new Error(`파일이 너무 큽니다 (${(size / 1024 / 1024).toFixed(0)}MB).`)
  }

  // 읽기 전용('r')으로 열어 메모리에 복사만 한다. 원본 파일은 이후 다시 건드리지 않는다.
  const buf = await readFile(filePath, { flag: 'r' })
  openedPaths.add(filePath.toLowerCase())
  return {
    fileName: basename(filePath),
    filePath,
    ext: ext as DrawingExt,
    size,
    data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  }
}

export function registerIpcHandlers(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle(IPC.openDrawing, async (event): Promise<OpenedFile | null> => {
    assertTrusted(event)
    const options: OpenDialogOptions = {
      title: '도면 열기',
      properties: ['openFile'],
      filters: [
        { name: 'CAD 도면 (*.dwg, *.dxf)', extensions: ['dwg', 'dxf'] },
        { name: 'AutoCAD DWG (*.dwg)', extensions: ['dwg'] },
        { name: 'DXF (*.dxf)', extensions: ['dxf'] }
      ]
    }
    const win = getWindow()
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const filePath = result.filePaths[0]
    if (result.canceled || !filePath) return null
    return readDrawingFile(filePath)
  })

  ipcMain.handle(IPC.openDropped, (event, filePath: string): Promise<OpenedFile> => {
    assertTrusted(event)
    if (!filePath) throw new Error('파일 위치를 알 수 없습니다. [DWG 열기]로 열어 주세요.')
    return readDrawingFile(String(filePath))
  })

  ipcMain.handle(IPC.reopenDrawing, (event, filePath: string): Promise<OpenedFile> => {
    assertTrusted(event)
    assertOpened(filePath)
    return readDrawingFile(filePath)
  })

  ipcMain.handle(IPC.readXref, async (event, hostPath: string, savedPath: string): Promise<OpenedFile | null> => {
    assertTrusted(event)
    assertOpened(hostPath)
    const found = await resolveXref(hostPath, String(savedPath), xrefFolders)
    return found ? readDrawingFile(found) : null
  })

  ipcMain.handle(IPC.addXrefFolder, async (event): Promise<string | null> => {
    assertTrusted(event)
    const options: OpenDialogOptions = { title: '외부 참조 도면이 있는 폴더 선택', properties: ['openDirectory'] }
    const win = getWindow()
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const dir = result.filePaths[0]
    if (result.canceled || !dir) return null
    xrefFolders.unshift(await indexFolder(dir))
    return dir
  })

  ipcMain.handle(IPC.saveText, async (event, opts: SaveTextOptions): Promise<string | null> => {
    assertTrusted(event)
    // 렌더러가 보낸 필터 중 허용된 내보내기 확장자만 남긴다
    const filters = (opts.filters ?? [{ name: 'CSV (*.csv)', extensions: ['csv'] }])
      .map((f) => ({ ...f, extensions: f.extensions.filter((e) => checkExportPath(`x.${e}`).ok) }))
      .filter((f) => f.extensions.length > 0)
    const defaultName = basename(opts.defaultFileName)
    const options: SaveDialogOptions = {
      title: '내보내기',
      defaultPath: join(app.getPath('documents'), checkExportPath(defaultName).ok ? defaultName : '내보내기.csv'),
      filters: filters.length ? filters : [{ name: 'CSV (*.csv)', extensions: ['csv'] }]
    }
    const win = getWindow()
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return null
    // 저장 창에서 기존 .dwg 등을 골랐더라도 도면 파일은 절대 덮어쓰지 않는다
    const guard = checkExportPath(result.filePath)
    if (!guard.ok) throw new Error(guard.reason)
    await writeFile(result.filePath, (opts.withBom ? '\uFEFF' : '') + opts.content, 'utf8')
    return result.filePath
  })

  ipcMain.handle(IPC.copyText, (event, text: string): void => {
    assertTrusted(event)
    clipboard.writeText(String(text))
  })

  ipcMain.handle(IPC.getAppInfo, (event): AppInfo => {
    assertTrusted(event)
    return { version: app.getVersion(), isPackaged: app.isPackaged, platform: process.platform }
  })
}
