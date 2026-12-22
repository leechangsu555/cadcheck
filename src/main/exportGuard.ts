import { extname } from 'node:path'

/**
 * CADCheck 는 도면을 "읽기만" 한다.
 * 프로그램이 디스크에 쓰는 유일한 경로는 내보내기(CSV 등)이며,
 * 여기서 허용한 확장자로만 저장할 수 있다 → 저장 창에서 .dwg 를 골라도 덮어쓸 수 없다.
 */
export const EXPORT_EXTENSIONS = ['csv', 'txt', 'scr'] as const

/** 어떤 경우에도 쓰지 않는 CAD 관련 확장자 (원본·백업·템플릿·도면 표준·잠금 파일) */
const CAD_EXTENSIONS = new Set(['dwg', 'dxf', 'dwt', 'dws', 'dwl', 'dwl2', 'bak', 'sv$', 'dxb', 'dwf', 'dwfx'])

export function checkExportPath(filePath: string): { ok: true } | { ok: false; reason: string } {
  const ext = extname(filePath).slice(1).toLowerCase()
  if (CAD_EXTENSIONS.has(ext)) {
    return { ok: false, reason: `도면 파일(.${ext})에는 저장할 수 없습니다. CADCheck 는 도면을 수정하지 않습니다.` }
  }
  if (!(EXPORT_EXTENSIONS as readonly string[]).includes(ext)) {
    return { ok: false, reason: `${EXPORT_EXTENSIONS.map((e) => '.' + e).join(', ')} 파일로만 저장할 수 있습니다.` }
  }
  return { ok: true }
}
