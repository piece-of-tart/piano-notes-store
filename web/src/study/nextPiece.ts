import { demoId } from '../collections'
import { cycles } from '../cycles'
import { genreGroups, type Genre } from '../genres'
import { mismatch, type Keys } from '../instrument/keyboard'
import type { Score } from '../shared'

// "Classical" covers the whole free collection and says little about a match.
const reasons: Record<Exclude<Genre, 'classical'>, string> = {
  study: 'Ещё один этюд',
  prelude: 'Ещё одна прелюдия',
  sonata: 'Ещё из сонатного репертуара',
  ragtime: 'Ещё один регтайм',
  dance: 'Тоже танцевальная пьеса',
  waltz: 'Ещё один вальс',
  minimalism: 'Тоже в духе минимализма',
  lyrical: 'Тоже лирическая пьеса',
  calm: 'Такое же спокойное настроение',
  bright: 'Тоже светлая по настроению',
  dramatic: 'Тоже с драматическим характером',
  horror: 'Тоже для тревожной сцены',
  energetic: 'Тоже энергичная пьеса',
}

// Only exact editions can be immediate neighbours in a curated program.
function following(id: string) {
  let next
  for (const cycle of cycles) {
    const index = cycle.editions.findIndex((n) => demoId(n) === id)
    const size = cycle.editions.length
    if (index >= 0 && index + 1 < size && (!next || size < next.size)) {
      next = { id: demoId(cycle.editions[index + 1]), title: cycle.title, size }
    }
  }
  return next
}

function versions(s: Score) {
  return [s.id, ...(s.arrangements ?? []).map((a) => a.id)]
}

type Suggestion = { score: Score; reason: string }

export function nextPieces(source: Score, items: Score[], excluded: string[], keys: Keys): Suggestion[] {
  const seen = new Set([...excluded, ...versions(source)])
  const next = following(source.id)
  const forms = genreGroups[0].tags
  const ranked: (Suggestion & { priority: number; rank: number })[] = []
  for (const score of items) {
    // Omit marked teaching excerpts. A regular edition may still be a single sonata movement.
    if (
      score.state !== 'published' ||
      score.price !== 0 ||
      !score.owned ||
      score.durationMs <= 0 ||
      score.level !== source.level ||
      score.excerpt ||
      !score.keyboard ||
      mismatch(score.keyboard, keys) ||
      versions(score).some((id) => seen.has(id))
    )
      continue

    if (next?.id === score.id) {
      ranked.push({ score, reason: 'Следом в программе «' + next.title + '»', priority: 2, rank: 0 })
      continue
    }

    const shared = source.genres.filter(
      (tag): tag is keyof typeof reasons => tag !== 'classical' && score.genres.includes(tag),
    )
    const closest = shared.find((tag) => forms.includes(tag)) ?? shared[0]
    const ratio =
      Math.max(source.durationMs, score.durationMs) / Math.min(source.durationMs, score.durationMs)
    if (!closest && ratio > 1.3) continue
    // Form outweighs mood. Doubling or halving the playing time costs two points.
    const similarity = shared.reduce((sum, tag) => sum + (forms.includes(tag) ? 3 : 1), 0)
    ranked.push({
      score,
      reason: closest ? reasons[closest] : 'Близкая длительность',
      priority: closest ? 1 : 0,
      rank: similarity - 2 * Math.log2(ratio),
    })
  }

  ranked.sort((a, b) => b.priority - a.priority || b.rank - a.rank || a.score.id.localeCompare(b.score.id))
  const choices: Suggestion[] = []
  for (const { score, reason } of ranked) {
    const ids = versions(score)
    if (ids.some((id) => seen.has(id))) continue
    for (const id of ids) seen.add(id)
    choices.push({ score, reason })
    if (choices.length === 3) break
  }
  return choices
}
