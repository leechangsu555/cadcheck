import type { DwgDatabase } from '@mlightcad/libredwg-web'

/** 도면 안에 저장된 외부 참조(XREF) 정의 */
export interface XrefDef {
  /** 호스트 도면의 블록 이름 */
  name: string
  /** 저장된 경로 (상대/절대, 다른 PC 의 경로일 수 있음) */
  path: string
  /** 중첩 참조(overlay)는 참조의 참조로는 불러오지 않는다 (AutoCAD 와 동일) */
  overlay: boolean
  /** AutoCAD 에서 "언로드" 해 둔 참조 */
  unloaded: boolean
}

/** 파싱된 도면 1개 + 이 도면이 참조하는 도면들 */
export interface CadDoc {
  fileName: string
  filePath: string
  db: DwgDatabase
  defs: XrefDef[]
  /** 소문자 블록 이름 → 읽어 온 참조 도면 */
  children: Map<string, CadDoc>
}

export interface XrefFile {
  fileName: string
  filePath: string
  ext: 'dwg' | 'dxf'
  data: Uint8Array
}

/** 참조 파일을 찾아 읽는 함수. 못 찾으면 null (앱에서는 메인 프로세스가 담당) */
export type FetchXref = (hostPath: string, xrefPath: string) => Promise<XrefFile | null>
