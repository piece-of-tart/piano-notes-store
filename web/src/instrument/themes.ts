import { demoId } from '../collections'
import type { Score } from '../shared'
import { guideData } from '../app/content'

// The cues refer to the specific published MIDI files, not a title or a
// level. The Go test checks melodic order across all editions of each family.
const { themeCues: cues, themeHints: listening } = guideData
const examples = new Map(cues.map((cue) => [demoId(cue.number), { ...cue, ...listening[cue.number] }]))

export function themeVersions(score: Score) {
  const parent = examples.get(score.id)
  if (!parent || !score.owned || score.price !== 0 || score.state !== 'published') return []
  const versions = (score.arrangements ?? []).flatMap((a) => {
    const cue = examples.get(a.id)
    if (!cue || cue.family !== parent.family || a.price !== 0 || a.durationMs < cue.end) return []
    return [{ ...cue, edition: a }]
  })
  if (!versions.some((v) => v.edition.id === score.id)) return []
  return versions.sort((a, b) => a.edition.level - b.edition.level)
}

// The overlay could have been open while the catalog was changing. Only
// audition exact, still-public siblings with the same playback timeline.
export function matchThemes(score: Score, items: Score[]) {
  return themeVersions(score).flatMap(({ edition, ...cue }) => {
    const item = items.find((s) => s.id === edition.id)
    return item?.owned &&
      item.state === 'published' &&
      item.price === 0 &&
      item.level === edition.level &&
      item.durationMs === edition.durationMs &&
      item.composer === score.composer &&
      item.title === score.title
      ? [{ ...cue, score: item }]
      : []
  })
}
