import type { OpenedFile } from '@shared/ipc'
import type { Drawing } from '@core/model/types'
import type { WorkerRequest, WorkerResponse } from '../workers/dwg.worker'

interface Pending {
  resolve: (d: Drawing) => void
  reject: (e: Error) => void
  onProgress?: (message: string) => void
}

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, Pending>()

/** Electron 이 붙이는 "Error invoking remote method ...: Error:" 접두어 제거 */
export function errorText(e: unknown): string {
  return String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method.*?Error: /, '')
}

async function answerXref(target: Worker, reqId: number, hostPath: string, savedPath: string): Promise<void> {
  let reply: WorkerRequest & { type: 'xref-reply' }
  try {
    // 경로를 모르는 도면은 참조를 찾을 기준 폴더가 없다
    const file = hostPath ? await window.cadcheck.readXref(hostPath, savedPath) : null
    reply = { type: 'xref-reply', reqId, file }
  } catch (e) {
    reply = { type: 'xref-reply', reqId, file: null, error: errorText(e) }
  }
  target.postMessage(reply, reply.file ? [reply.file.data.buffer as ArrayBuffer] : [])
}

function getWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('../workers/dwg.worker.ts', import.meta.url), { type: 'module' })
  worker = w
  w.onmessage = (e: MessageEvent<WorkerResponse>) => {
    const msg = e.data
    if (msg.type === 'xref-request') {
      void answerXref(w, msg.reqId, msg.hostPath, msg.savedPath)
      return
    }
    const p = pending.get(msg.id)
    if (!p) return
    if (msg.type === 'progress') return p.onProgress?.(msg.message)
    pending.delete(msg.id)
    if (msg.type === 'done') p.resolve(msg.drawing)
    else p.reject(new Error(msg.error))
  }
  w.onerror = (e) => {
    // 워커가 죽으면(메모리 부족 등) 대기 중인 요청을 모두 실패 처리하고 다음 요청 때 새로 만든다
    for (const p of pending.values()) p.reject(new Error(e.message || 'DWG 파서가 비정상 종료되었습니다.'))
    pending.clear()
    w.terminate()
    worker = null
  }
  return w
}

/** 도면을 워커에서 파싱 (file.data 의 소유권은 워커로 넘어감) */
export function parseDrawing(file: OpenedFile, onProgress?: (message: string) => void): Promise<Drawing> {
  return new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject, onProgress })
    const req: WorkerRequest = {
      type: 'parse',
      id,
      input: { bytes: file.data, ext: file.ext, name: file.fileName, filePath: file.filePath }
    }
    getWorker().postMessage(req, [file.data.buffer as ArrayBuffer])
  })
}
