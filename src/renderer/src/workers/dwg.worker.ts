/**
 * DWG 파싱 전용 Web Worker.
 * libredwg(WASM) 파싱은 수 초가 걸릴 수 있어 UI 스레드와 분리한다.
 */
import { LibreDwg, createModule } from '@mlightcad/libredwg-web'
import wasmUrl from '@libredwg-wasm?url'
import { parseCadBytes, type CadExt } from '@core/dwg/parseCad'
import type { Drawing } from '@core/model/types'

export interface ParseRequest {
  id: number
  bytes: Uint8Array
  ext: CadExt
  name: string
}

export type ParseResponse =
  | { id: number; ok: true; drawing: Drawing }
  | { id: number; ok: false; error: string }

let libPromise: Promise<LibreDwg> | null = null

function getLib(): Promise<LibreDwg> {
  libPromise ??= createModule({ locateFile: () => wasmUrl }).then((mod) => LibreDwg.createByWasmInstance(mod))
  return libPromise
}

// tsconfig 가 DOM lib 기준이라 워커 전역 객체는 필요한 부분만 타입을 좁혀 쓴다
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<ParseRequest>) => void) | null
  postMessage(message: ParseResponse): void
}

ctx.onmessage = async (event: MessageEvent<ParseRequest>) => {
  const { id, bytes, ext, name } = event.data
  try {
    const t0 = performance.now()
    const lib = await getLib()
    const drawing = parseCadBytes(lib, bytes, ext, name)
    drawing.stats.parseMs = Math.round(performance.now() - t0)
    ctx.postMessage({ id, ok: true, drawing } satisfies ParseResponse)
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies ParseResponse)
  }
}
