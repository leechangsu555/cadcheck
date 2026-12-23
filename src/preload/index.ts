import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { IPC, type CadCheckApi, type UpdateStatus } from '@shared/ipc'

/**
 * 렌더러에는 Node/Electron 객체를 직접 노출하지 않고,
 * 필요한 기능만 window.cadcheck 로 좁게 공개한다. (sandbox: true)
 */
const api: CadCheckApi = {
  openDrawing: () => ipcRenderer.invoke(IPC.openDrawing),
  // 경로는 실제로 끌어다 놓은 File 객체에서만 얻는다 (렌더러가 임의 경로를 넘길 수 없음)
  openDropped: (file) => ipcRenderer.invoke(IPC.openDropped, webUtils.getPathForFile(file)),
  reopenDrawing: (filePath) => ipcRenderer.invoke(IPC.reopenDrawing, filePath),
  readXref: (hostPath, savedPath) => ipcRenderer.invoke(IPC.readXref, hostPath, savedPath),
  addXrefFolder: () => ipcRenderer.invoke(IPC.addXrefFolder),
  saveText: (options) => ipcRenderer.invoke(IPC.saveText, options),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  getAppInfo: () => ipcRenderer.invoke(IPC.getAppInfo),
  getUpdateStatus: () => ipcRenderer.invoke(IPC.updateGetStatus),
  checkForUpdates: () => ipcRenderer.invoke(IPC.updateCheck),
  installUpdate: () => ipcRenderer.invoke(IPC.updateInstall),
  onUpdateStatus: (callback) => {
    const listener = (_e: IpcRendererEvent, status: UpdateStatus): void => callback(status)
    ipcRenderer.on(IPC.updateStatus, listener)
    return () => ipcRenderer.removeListener(IPC.updateStatus, listener)
  }
}

contextBridge.exposeInMainWorld('cadcheck', api)
