import type { Schema } from './shared'

export type Match = Schema['RequestMatch']
export type Edition = Schema['RequestEdition']
export const requestLimit = 20
type Identity = Omit<Schema['PieceRequest'], 'id'>

// Keep punctuation, movement numbers and ё distinct from е. An accent
// written as a combining mark is equivalent to the precomposed character.
const normalized = (s: string) => s.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase()

export function sameRequest(a: Identity, b: Identity) {
  return (
    a.level === b.level &&
    normalized(a.title) === normalized(b.title) &&
    normalized(a.artist) === normalized(b.artist)
  )
}

export const matchLabels = {
  exact: 'Есть в каталоге',
  excerpt: 'Нашёлся только фрагмент',
  options: 'Сверить варианты',
  none: 'Точных совпадений нет',
}

const validLevel = (n: number) => Number.isInteger(n) && n >= 1 && n <= 3
const text = (value: string) => typeof value === 'string' && value.trim() !== ''

// Use the server's single snapshot, including additions or removals from
// another tab. A broken response must never turn into "no matches".
export function matchIndex(rows: Match[]) {
  const results = new Map<string, Match>()
  if (!Array.isArray(rows) || rows.length > requestLimit) throw new Error('Invalid request list')
  for (const row of rows) {
    const { request, status, editions, total } = row
    if (
      !text(request?.id) ||
      results.has(request.id) ||
      !text(request.title) ||
      !text(request.artist) ||
      !validLevel(request.level) ||
      !Object.hasOwn(matchLabels, status) ||
      !Number.isSafeInteger(total) ||
      !Array.isArray(editions) ||
      editions.length !== Math.min(total, 6) ||
      (status === 'none') !== (total === 0) ||
      new Set(editions.map((e) => e.id)).size !== editions.length ||
      editions.some(
        (e) =>
          typeof e.id !== 'string' ||
          !/^[a-zA-Z0-9-]{1,128}$/.test(e.id) ||
          !text(e.title) ||
          !text(e.composer) ||
          (e.arranger !== undefined && typeof e.arranger !== 'string') ||
          (e.excerpt !== undefined && typeof e.excerpt !== 'boolean') ||
          !validLevel(e.level) ||
          !Number.isSafeInteger(e.pages) ||
          e.pages < 1 ||
          !Number.isSafeInteger(e.price) ||
          e.price < 0,
      )
    )
      throw new Error('Invalid request result')
    if (
      (status === 'exact' || status === 'excerpt') &&
      (total !== 1 || editions[0].level !== request.level || (status === 'excerpt') !== !!editions[0].excerpt)
    )
      throw new Error('Invalid edition match')
    results.set(request.id, row)
  }
  return results
}

export function matchSummary(matches: Map<string, Match>) {
  const counts = { exact: 0, excerpt: 0, options: 0, none: 0 }
  for (const { status } of matches.values()) counts[status]++
  return counts
}
