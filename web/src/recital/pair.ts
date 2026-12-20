import type { Genre } from '../genres'
import { mismatch, type Keys } from '../instrument/keyboard'
import type { Score } from '../shared'
import { isTonality, keyName } from '../tonality/keys'

export const pauseMs = 15_000
type Option = { score: Score; reason: string }

const moods = {
  calm: 'спокойная',
  energetic: 'энергичная',
  bright: 'светлая',
  dramatic: 'драматичная',
  lyrical: 'лирическая',
  horror: 'тревожная',
}
type Mood = keyof typeof moods
const contrasts: [Mood, Mood][] = [
  ['calm', 'energetic'],
  ['bright', 'dramatic'],
  ['bright', 'horror'],
  ['calm', 'horror'],
  ['lyrical', 'energetic'],
  ['lyrical', 'dramatic'],
]

const forms: Partial<Record<Genre, string>> = {
  study: 'этюд',
  prelude: 'прелюдия',
  sonata: 'сонатная музыка',
  ragtime: 'регтайм',
  waltz: 'вальс',
  dance: 'танец',
  minimalism: 'минимализм',
}

function clean(text: string) {
  return text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase()
}

function sameWork(first: Score, second: Score) {
  const editions = new Set([first.id, ...(first.arrangements ?? []).map((a) => a.id)])
  return (
    first.workId === second.workId ||
    editions.has(second.id) ||
    second.arrangements?.some((a) => editions.has(a.id)) ||
    (clean(first.title) === clean(second.title) && clean(first.composer) === clean(second.composer))
  )
}

// Use only explicit metadata. In particular a dance need not be fast and
// a longer recording need not be more difficult.
function difference(first: Score, next: Score) {
  const before = first.genres.filter((tag) => !next.genres.includes(tag))
  const after = next.genres.filter((tag) => !first.genres.includes(tag))
  for (const [a, b] of contrasts) {
    const [from, to] = before.includes(a) ? [a, b] : [b, a]
    if (before.includes(from) && after.includes(to)) {
      return { priority: 5, reason: 'Сначала ' + moods[from] + ' пьеса, затем ' + moods[to] }
    }
  }
  const from = before.find((tag) => forms[tag])
  const to = after.find((tag) => forms[tag])
  if (from && to) return { priority: 4, reason: 'Сначала ' + forms[from] + ', затем ' + forms[to] }
  const a = first.tonality
  const b = next.tonality
  if (a && b && a !== b && isTonality(a) && isTonality(b)) {
    return {
      priority: a.endsWith('m') !== b.endsWith('m') ? 3 : 2,
      reason: keyName(a) + ', затем ' + keyName(b).toLowerCase(),
    }
  }
  const names = [first.composer, next.composer].map(clean)
  if (names[0] !== names[1] && names.every((name) => name && name !== 'неизвестный автор')) {
    return { priority: 1, reason: 'Пьеса другого автора' }
  }
  const delta = next.durationMs - first.durationMs
  if (Math.abs(delta) >= pauseMs) {
    return { priority: 0, reason: delta > 0 ? 'Вторая запись длиннее первой' : 'Вторая запись короче первой' }
  }
  return undefined
}

function playable(score: Score, keys?: Keys) {
  return (
    score.state === 'published' &&
    !score.excerpt &&
    Number.isSafeInteger(score.durationMs) &&
    score.durationMs > 0 &&
    (!keys || (score.keyboard && !mismatch(score.keyboard, keys)))
  )
}

export function pairOptions(
  first: Score,
  candidates: Score[],
  limitMs: number,
  keys?: Keys,
  pause = pauseMs,
): Option[] {
  if (!playable(first, keys) || !Number.isSafeInteger(limitMs) || !Number.isSafeInteger(pause) || pause < 0)
    return []
  // The slot covers the full performances, even if the first is preview-only.
  const remaining = limitMs - pause - first.durationMs
  if (remaining <= 0) return []
  const ranked: (Option & { priority: number })[] = []
  for (const score of candidates) {
    if (
      !playable(score, keys) ||
      score.price !== 0 ||
      !score.owned ||
      score.level !== first.level ||
      score.durationMs > remaining ||
      sameWork(first, score)
    )
      continue
    const contrast = difference(first, score)
    if (contrast) ranked.push({ score, ...contrast })
  }
  // Fill the slot within each contrast tier. Prefer two distinct composers
  // when the second option has an equally good alternative.
  ranked.sort(
    (a, b) =>
      b.priority - a.priority ||
      b.score.durationMs - a.score.durationMs ||
      a.score.id.localeCompare(b.score.id) ||
      (b.score.arrangements?.length ?? 0) - (a.score.arrangements?.length ?? 0),
  )
  if (!ranked.length) return []
  const best = ranked[0]
  const others = ranked.slice(1).filter(({ score }) => !sameWork(best.score, score))
  const second =
    others.find(
      ({ priority, score }) =>
        priority === others[0].priority && clean(score.composer) !== clean(best.score.composer),
    ) ?? others[0]
  return (second ? [best, second] : [best]).map(({ score, reason }) => ({ score, reason }))
}
