import type { CadExt } from '@core/dwg/parseCad'
import type { Drawing } from '@core/model/types'
import type { ParseRequest, ParseResponse } from '../workers/dwg.worker'

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (d: Drawing) => void; reject: (e: Error) => void }>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('../workers/dwg.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<ParseResponse>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    pending.delete(e.data.id)
    if (e.data.ok) p.resolve(e.data.drawing)
    else p.reject(new Error(e.data.error))
  }
  worker.onerror = (e) => {
    // 워커가 죽으면(메모리 부족 등) 대기 중인 요청을 모두 실패 처리하고 다음 요청 때 새로 만든다
    for (const p of pending.values()) p.reject(new Error(e.message || 'DWG 파서가 비정상 종료되었습니다.'))
    pending.clear()
    worker?.terminate()
    worker = null
  }
  return worker
}

/** 도면 바이트를 워커에서 파싱 (bytes 의 소유권은 워커로 넘어감) */
export function parseCad(bytes: Uint8Array, ext: CadExt, name: string): Promise<Drawing> {
  return new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    const req: ParseRequest = { id, bytes, ext, name }
    getWorker().postMessage(req, [bytes.buffer as ArrayBuffer])
  })
}

export function extOf(fileName: string): CadExt | null {
  const ext = fileName.split('.').pop()?.toLowerCase()
  return ext === 'dwg' || ext === 'dxf' ? ext : null
}
