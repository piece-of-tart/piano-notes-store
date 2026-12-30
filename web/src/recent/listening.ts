export const limit = 12
export const historyKey = (userId?: string) => 'pianoforma.listening.' + (userId ?? 'guest')
type List = { ids: string[]; paused: boolean }
type Snapshot = List & { temporary: boolean }
const fallback = new Map<string, List>()
const valid = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(id)

export function decodeList(raw: string | null): List {
  try {
    const data = JSON.parse(raw ?? 'null')
    return {
      ids: Array.isArray(data?.ids) ? [...new Set<string>(data.ids.filter(valid))].slice(0, limit) : [],
      paused: data?.paused === true,
    }
  } catch {
    return { ids: [], paused: false }
  }
}

// A successful write in another tab supersedes any quota-limited copy.
export function syncList(event: StorageEvent) {
  if (event.key === null) fallback.clear()
  else fallback.delete(event.key)
}

export function readList(key: string): Snapshot {
  const prior = fallback.get(key)
  if (prior) return { ...prior, temporary: true }
  try {
    return { ...decodeList(localStorage.getItem(key)), temporary: false }
  } catch {
    return { ids: [], paused: false, temporary: true }
  }
}

// Never store personal details, availability, access flags or media. Write
// the two allowed fields explicitly even when called with a larger object.
export function saveList(key: string, { ids, paused }: List): Snapshot {
  const value = { ids, paused }
  try {
    if (!ids.length && !paused) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
    fallback.delete(key)
    return { ...value, temporary: false }
  } catch {
    fallback.set(key, value)
    return { ...value, temporary: true }
  }
}

export function rememberPlay(key: string, id: string) {
  if (!valid(id)) return
  const { ids, paused } = readList(key)
  if (paused || ids[0] === id) return
  saveList(key, { ids: [id, ...ids.filter((s) => s !== id)].slice(0, limit), paused })
}
