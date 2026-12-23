import { Dwg_File_Type, type LibreDwg } from '@mlightcad/libredwg-web'
import type { Drawing, XrefInfo } from '../model/types'
import { convertDatabase } from './convertDatabase'
import type { CadDoc, FetchXref, XrefDef } from './xref'

export type CadExt = 'dwg' | 'dxf'

/** 외부 참조가 비정상적으로 많은 도면에 대비한 상한 */
const MAX_XREF_FILES = 200

/** 도면 파일 1개 → DwgDatabase + 외부 참조 정의 */
function readDoc(lib: LibreDwg, bytes: Uint8Array, ext: CadExt, fileName: string, filePath: string): CadDoc {
  if (ext === 'dwg') {
    const magic = String.fromCharCode(...bytes.subarray(0, 4))
    if (magic !== 'AC10') {
      throw new Error('DWG 파일 형식이 아닙니다. (파일이 손상되었거나 다른 형식일 수 있습니다)')
    }
  }

  // libredwg 가 내부적으로 버퍼를 복사하므로 정확한 범위의 ArrayBuffer 를 넘긴다
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const ptr = lib.dwg_read_data(buffer, ext === 'dxf' ? Dwg_File_Type.DXF : Dwg_File_Type.DWG)
  if (ptr == null) {
    throw new Error('도면을 읽지 못했습니다. 지원하지 않는 버전이거나 손상된 파일일 수 있습니다.')
  }

  try {
    // convert() 결과에는 참조 경로가 없어 BLOCK_HEADER 에서 직접 읽는다
    const defs: XrefDef[] = []
    for (const header of lib.dwg_getall_BLOCK_HEADER(ptr)) {
      const field = (name: string): unknown => lib.dwg_dynapi_entity_value(header, name)?.data
      if (!field('blkisxref')) continue
      const name = String(field('name') ?? '')
      const path = String(field('xref_pname') ?? '')
      // DWG 규격: 이 비트가 0 이면 로드됨, 1 이면 언로드됨
      if (name && path) defs.push({ name, path, overlay: !!field('xrefoverlaid'), unloaded: field('xref_loaded') === 1 })
    }
    return { fileName, filePath, db: lib.convert(ptr), defs, children: new Map() }
  } finally {
    lib.dwg_free(ptr)
  }
}

export interface ParseCadInput {
  bytes: Uint8Array
  ext: CadExt
  name: string
  /** 본 도면의 전체 경로 (모르면 '' — 외부 참조를 찾을 수 없음) */
  filePath: string
}

/**
 * DWG/DXF 바이트 → Drawing. 외부 참조 도면도 fetchXref 로 받아 함께 펼친다.
 * LibreDwg 인스턴스(WASM)는 호출하는 쪽(Web Worker 또는 Node 테스트)이 만들어 넘긴다.
 */
export async function parseCad(
  lib: LibreDwg,
  input: ParseCadInput,
  fetchXref: FetchXref,
  onProgress?: (message: string) => void
): Promise<Drawing> {
  const t0 = performance.now()
  const root = readDoc(lib, input.bytes, input.ext, input.name, input.filePath)

  const xrefs: XrefInfo[] = []
  // 같은 파일을 여러 도면이 참조해도 한 번만 읽는다 (순환 참조도 여기서 끊긴다)
  const cache = new Map<string, CadDoc | Error>([[root.filePath.toLowerCase(), root]])
  const queue: { doc: CadDoc; depth: number }[] = [{ doc: root, depth: 0 }]
  const queued = new Set<CadDoc>([root])

  for (let next = queue.shift(); next; next = queue.shift()) {
    const { doc, depth } = next
    for (const def of doc.defs) {
      if (def.overlay && depth > 0) continue
      const info: XrefInfo = { name: def.name, savedPath: def.path, status: 'missing', host: doc.fileName }
      xrefs.push(info)
      if (def.unloaded) {
        info.status = 'unloaded'
        continue
      }
      onProgress?.(`외부 참조 읽는 중 (${xrefs.length}): ${def.name}`)
      try {
        const file = await fetchXref(doc.filePath, def.path)
        if (!file) continue
        info.filePath = file.filePath
        const key = file.filePath.toLowerCase()
        let child = cache.get(key)
        if (!child) {
          if (cache.size > MAX_XREF_FILES) throw new Error(`외부 참조가 ${MAX_XREF_FILES}개를 넘어 건너뜁니다.`)
          try {
            child = readDoc(lib, file.data, file.ext, file.fileName, file.filePath)
          } catch (e) {
            child = e instanceof Error ? e : new Error(String(e))
          }
          cache.set(key, child)
        }
        if (child instanceof Error) throw child
        doc.children.set(def.name.toLowerCase(), child)
        info.status = 'loaded'
        if (!queued.has(child)) {
          queued.add(child)
          queue.push({ doc: child, depth: depth + 1 })
        }
      } catch (e) {
        info.status = 'error'
        info.message = e instanceof Error ? e.message : String(e)
      }
    }
  }

  const drawing = convertDatabase(root, input.name, input.ext, 0)
  drawing.xrefs = xrefs
  drawing.stats.parseMs = Math.round(performance.now() - t0)
  return drawing
}
