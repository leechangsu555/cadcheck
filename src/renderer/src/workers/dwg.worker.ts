/**
 * DWG 파싱 전용 Web Worker.
 * libredwg(WASM) 파싱은 수 초가 걸릴 수 있어 UI 스레드와 분리한다.
 * 외부 참조 파일은 워커가 직접 읽을 수 없으므로 화면(→ 메인 프로세스)에 요청해 받는다.
 */
import { LibreDwg, createModule } from '@mlightcad/libredwg-web'
import wasmUrl from '@libredwg-wasm?url'
import { parseCad, type ParseCadInput } from '@core/dwg/parseCad'
import type { XrefFile } from '@core/dwg/xref'
import { geometryBuffers } from '@core/model/geometry'
import type { Drawing } from '@core/model/types'

export type WorkerRequest =
  | { type: 'parse'; id: number; input: ParseCadInput }
  | { type: 'xref-reply'; reqId: number; file: XrefFile | null; error?: string }

export type WorkerResponse =
  | { type: 'done'; id: number; drawing: Drawing }
  | { type: 'failed'; id: number; error: string }
  | { type: 'progress'; id: number; message: string }
  | { type: 'xref-request'; reqId: number; hostPath: string; savedPath: string }

let libPromise: Promise<LibreDwg> | null = null

function getLib(): Promise<LibreDwg> {
  libPromise ??= createModule({ locateFile: () => wasmUrl }).then((mod) => LibreDwg.createByWasmInstance(mod))
  return libPromise
}

// tsconfig 가 DOM lib 기준이라 워커 전역 객체는 필요한 부분만 타입을 좁혀 쓴다
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void
}

let nextReq = 1
const waiting = new Map<number, { resolve: (f: XrefFile | null) => void; reject: (e: Error) => void }>()

const fetchXref = (hostPath: string, savedPath: string): Promise<XrefFile | null> =>
  new Promise((resolve, reject) => {
    const reqId = nextReq++
    waiting.set(reqId, { resolve, reject })
    ctx.postMessage({ type: 'xref-request', reqId, hostPath, savedPath })
  })

ctx.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data
  if (msg.type === 'xref-reply') {
    const w = waiting.get(msg.reqId)
    waiting.delete(msg.reqId)
    if (msg.error) w?.reject(new Error(msg.error))
    else w?.resolve(msg.file)
    return
  }
  const { id, input } = msg
  try {
    const drawing = await parseCad(await getLib(), input, fetchXref, (message) => ctx.postMessage({ type: 'progress', id, message }))
    // 좌표 배열은 복사하지 않고 소유권만 넘긴다 (대형 도면에서 메모리 부족 방지)
    ctx.postMessage({ type: 'done', id, drawing }, geometryBuffers(drawing))
  } catch (err) {
    ctx.postMessage({ type: 'failed', id, error: err instanceof Error ? err.message : String(err) })
  }
}
