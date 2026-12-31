import { entries } from '../app/content'
import { demoId } from '../collections'
import type { Edition } from '../shared/editorial'
import type { Score } from '../shared'

export type Profile = {
  key: string
  name: string
  editions: Edition[]
  intro: string
  pick: Edition
  cover: number
  journal?: string
}
export const profiles = entries.flatMap((item): Profile[] =>
  item.kind === 'composer' && item.body.pick
    ? [{ ...item.body, key: item.slug, name: item.title, pick: item.body.pick, cover: item.assetId }]
    : [],
)
export const portraits = entries
  .filter((item) => item.kind === 'composer' && item.assetKind === 'portrait')
  .map((item) => item.slug)

// Use the full catalogue credit, including co-authors in their printed order.
// Neither a familiar name on a new edition nor a stale ID is enough on its own.
const credits = new Map<string, Profile[]>()
for (const author of profiles) {
  for (const n of author.editions) {
    const id = demoId(n)
    credits.set(id, [...(credits.get(id) ?? []), author])
  }
}

// Profile membership is curated even if an editor updates a biography's
// heading. The score itself keeps its printed credit until a complete match.
export function profilesForEdition(id: string): readonly Profile[] {
  return credits.get(id) ?? []
}

export function authorsOf(score: Pick<Score, 'id' | 'composer'>): Profile[] {
  const authors = credits.get(score.id)
  return authors && authors.map((author) => author.name).join(' и ') === score.composer ? [...authors] : []
}
