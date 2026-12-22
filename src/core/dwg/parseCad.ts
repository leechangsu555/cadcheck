import { Dwg_File_Type, type LibreDwg } from '@mlightcad/libredwg-web'
import type { Drawing } from '../model/types'
import { convertDatabase } from './convertDatabase'

export type CadExt = 'dwg' | 'dxf'

/**
 * DWG/DXF 바이트 → Drawing.
 * LibreDwg 인스턴스(WASM)는 호출하는 쪽(Web Worker 또는 Node 테스트)이 만들어 넘긴다.
 */
export function parseCadBytes(lib: LibreDwg, bytes: Uint8Array, ext: CadExt, name: string): Drawing {
  if (ext === 'dwg') {
    const magic = String.fromCharCode(...bytes.subarray(0, 4))
    if (magic !== 'AC10') {
      throw new Error('DWG 파일 형식이 아닙니다. (파일이 손상되었거나 다른 형식일 수 있습니다)')
    }
  }

  const t0 = performance.now()
  // libredwg 가 내부적으로 버퍼를 복사하므로 정확한 범위의 ArrayBuffer 를 넘긴다
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const ptr = lib.dwg_read_data(buffer, ext === 'dxf' ? Dwg_File_Type.DXF : Dwg_File_Type.DWG)
  if (ptr == null) {
    throw new Error('도면을 읽지 못했습니다. 지원하지 않는 버전이거나 손상된 파일일 수 있습니다.')
  }

  let db
  try {
    db = lib.convert(ptr)
  } finally {
    lib.dwg_free(ptr)
  }
  return convertDatabase(db, name, ext, Math.round(performance.now() - t0))
}
