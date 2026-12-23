import { readdir, stat } from 'node:fs/promises'
import { win32 as path } from 'node:path'

/**
 * 외부 참조(XREF) 파일 찾기. 읽기만 하고 아무것도 바꾸지 않는다.
 *
 * 도면에 저장된 경로는 다른 PC 의 경로인 경우가 많으므로 다음 순서로 찾는다.
 *  1. 저장된 경로 그대로 (상대 경로는 도면 폴더 기준)
 *  2. 도면과 같은 폴더의 같은 이름
 *  3. 도면 폴더와 그 상위 폴더들에서 저장된 경로의 뒷부분(예: "xref\구조.dwg")
 *  4. 사용자가 지정한 참조 폴더(하위 폴더 포함)에서 같은 이름
 */

const MAX_ANCESTORS = 4
const MAX_INDEX_DEPTH = 8
const MAX_INDEX_ENTRIES = 50_000

const uncServer = (p: string): string | null => /^[\\/]{2}([^\\/]+)/.exec(p)?.[1]?.toLowerCase() ?? null

const isFile = async (p: string): Promise<boolean> => {
  try {
    return (await stat(p)).isFile()
  } catch {
    return false
  }
}

function withExt(p: string): string {
  return /\.(dwg|dxf)$/i.test(p) ? p : `${p}.dwg`
}

/** 1~3 단계의 후보 경로 (앞쪽이 우선) */
export function xrefCandidates(hostPath: string, savedPath: string): string[] {
  const saved = withExt(savedPath.trim())
  const hostDir = path.dirname(hostPath)
  const out: string[] = []

  // 도면에 적힌 네트워크 서버(\\서버)로는, 도면 자체가 그 서버에 있을 때만 접속한다.
  // (모르는 사람이 준 도면이 외부 서버로 Windows 로그인 정보를 보내게 만드는 것을 방지)
  const server = uncServer(saved)
  if (!server || server === uncServer(hostPath)) out.push(path.resolve(hostDir, saved))

  const parts = saved
    .replace(/^[a-z]:/i, '')
    .split(/[\\/]+/)
    .filter((s) => s && s !== '.' && s !== '..')
  out.push(path.join(hostDir, parts[parts.length - 1]!))

  let dir = hostDir
  for (let up = 0; up <= MAX_ANCESTORS; up++) {
    // 상위 폴더에서는 엉뚱한 동명 파일을 고르지 않도록 "폴더+파일" 이 모두 맞을 때만
    for (let k = 0; k < parts.length - 1; k++) out.push(path.join(dir, ...parts.slice(k)))
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  const seen = new Set<string>()
  return out.filter((p) => !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()))
}

/** 폴더 안(하위 포함)의 도면 파일을 이름별로 모은다 */
export async function indexFolder(root: string): Promise<Map<string, string[]>> {
  const index = new Map<string, string[]>()
  let count = 0
  const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
  for (let next = queue.shift(); next && count < MAX_INDEX_ENTRIES; next = queue.shift()) {
    let entries
    try {
      entries = await readdir(next.dir, { withFileTypes: true })
    } catch {
      continue // 권한 없는 폴더 등
    }
    for (const e of entries) {
      count++
      const full = path.join(next.dir, e.name)
      if (e.isDirectory()) {
        if (next.depth < MAX_INDEX_DEPTH) queue.push({ dir: full, depth: next.depth + 1 })
      } else if (/\.(dwg|dxf)$/i.test(e.name)) {
        const key = e.name.toLowerCase()
        const list = index.get(key)
        if (list) list.push(full)
        else index.set(key, [full])
      }
    }
  }
  return index
}

/** 같은 이름이 여러 개면 저장된 경로와 뒤쪽 폴더 이름이 가장 많이 겹치는 것 */
export function pickBest(savedPath: string, matches: string[]): string | null {
  const want = withExt(savedPath).toLowerCase().split(/[\\/]+/).reverse()
  let best: string | null = null
  let bestScore = -1
  for (const m of matches) {
    const have = m.toLowerCase().split(/[\\/]+/).reverse()
    let score = 0
    while (score < want.length && want[score] === have[score]) score++
    if (score > bestScore) {
      best = m
      bestScore = score
    }
  }
  return best
}

export async function resolveXref(
  hostPath: string,
  savedPath: string,
  folderIndexes: ReadonlyArray<Map<string, string[]>>
): Promise<string | null> {
  for (const c of xrefCandidates(hostPath, savedPath)) if (await isFile(c)) return c
  const base = path.basename(withExt(savedPath)).toLowerCase()
  for (const index of folderIndexes) {
    const hit = pickBest(savedPath, index.get(base) ?? [])
    if (hit) return hit
  }
  return null
}
