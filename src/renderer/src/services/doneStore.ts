/** "수정완료" 표시를 이 PC 에 도면별로 저장한다. 도면 파일에는 아무것도 쓰지 않는다. */
const PREFIX = 'cadcheck.done:'

export function loadDone(drawingId: string): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(PREFIX + drawingId.toLowerCase()) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}

/** 저장 공간이 부족하면 false */
export function saveDone(drawingId: string, keys: ReadonlySet<string>): boolean {
  try {
    const key = PREFIX + drawingId.toLowerCase()
    if (keys.size === 0) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify([...keys]))
    return true
  } catch {
    return false
  }
}
