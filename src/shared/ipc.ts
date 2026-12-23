/**
 * 메인 ↔ 프리로드 ↔ 렌더러가 공유하는 IPC 계약.
 * 새 기능(.scr 내보내기 등)을 추가할 때는 여기에 채널과 타입을 먼저 정의한다.
 */

export const IPC = {
  openDrawing: 'file:open-drawing',
  openDropped: 'file:open-dropped',
  reopenDrawing: 'file:reopen',
  readXref: 'file:read-xref',
  addXrefFolder: 'file:add-xref-folder',
  saveText: 'file:save-text',
  copyText: 'clipboard:write-text',
  getAppInfo: 'app:get-info',
  updateStatus: 'updater:status',
  updateGetStatus: 'updater:get-status',
  updateCheck: 'updater:check',
  updateInstall: 'updater:install'
} as const

/** 한 번에 열 수 있는 도면 파일 최대 크기 (300MB) */
export const MAX_DRAWING_BYTES = 300 * 1024 * 1024

export type DrawingExt = 'dwg' | 'dxf'

export interface OpenedFile {
  fileName: string
  filePath: string
  ext: DrawingExt
  size: number
  /** 원본 바이트. 파싱은 렌더러의 Web Worker(libredwg WASM)에서 수행 */
  data: Uint8Array
}

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface SaveTextOptions {
  defaultFileName: string
  content: string
  filters?: FileFilter[]
  /** Excel 에서 한글 CSV 가 깨지지 않도록 UTF-8 BOM 추가 */
  withBom?: boolean
}

export interface AppInfo {
  version: string
  isPackaged: boolean
  platform: string
}

export type UpdateStatus =
  | { state: 'disabled' } // 개발 모드(패키징 전)
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'available'; version: string }
  | { state: 'not-available' }
  | { state: 'downloading'; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string }

/** window.cadcheck 로 노출되는 API */
export interface CadCheckApi {
  openDrawing(): Promise<OpenedFile | null>
  /** 창에 끌어다 놓은 파일 열기 (경로를 알아야 외부 참조를 찾을 수 있음) */
  openDropped(file: File): Promise<OpenedFile>
  /** 이미 연 도면을 디스크에서 다시 읽기 */
  reopenDrawing(filePath: string): Promise<OpenedFile>
  /** 도면(hostPath)에 저장된 외부 참조 경로로 파일을 찾아 읽기. 못 찾으면 null */
  readXref(hostPath: string, savedPath: string): Promise<OpenedFile | null>
  /** 외부 참조를 찾을 폴더를 사용자에게 고르게 함. 취소하면 null */
  addXrefFolder(): Promise<string | null>
  /** 저장된 경로, 취소 시 null */
  saveText(options: SaveTextOptions): Promise<string | null>
  copyText(text: string): Promise<void>
  getAppInfo(): Promise<AppInfo>
  getUpdateStatus(): Promise<UpdateStatus>
  checkForUpdates(): Promise<void>
  installUpdate(): Promise<void>
  /** 구독 해제 함수를 반환 */
  onUpdateStatus(callback: (status: UpdateStatus) => void): () => void
}
