import { entries } from './app/content'
import type { Edition, Entry } from './shared/editorial'

export { editionID as demoId } from './shared/editorial'

export type Collection = {
  key: string
  title: string
  cover: number
  caption: string
  description: string
  editions: Edition[]
  movements?: boolean
}

export function collectionsOf(kind: 'collection' | 'cycle', items: Entry[]) {
  return items.flatMap((item): Collection[] =>
    item.kind === kind && item.body.editions.length
      ? [{ ...item.body, key: item.slug, title: item.title, cover: item.assetId }]
      : [],
  )
}

export const collections = collectionsOf('collection', entries)
