import type { Schema } from '../shared'

export type Edition = Schema['EditionRef']
export type Comparison = Schema['EditorialComparison']
export type Article = Schema['EditorialArticle']
export type Section = Article['sections'][number]
// The editor lets a composer draft start without a recommendation. Saving
// requires one of the selected editions, as specified by the API.
type Composer = Omit<Schema['EditorialComposer'], 'pick'> & { pick?: Edition }
type Collection = Schema['EditorialCollection']
export type EntryKind = Schema['EditorialEntry']['kind']
export type Entry = Omit<Schema['EditorialEntry'], 'body' | 'kind'> &
  (
    | { kind: 'article'; body: Article }
    | { kind: 'composer'; body: Composer }
    | { kind: 'collection' | 'cycle'; body: Collection }
    | { kind: 'banner'; body: Record<string, never> }
  )

export function editionID(value: Edition) {
  return typeof value === 'string' ? value : '10000000-0000-4000-8000-' + String(value).padStart(12, '0')
}

export function editionRef(id: string): Edition {
  const match = /^10000000-0000-4000-8000-(\d{12})$/.exec(id)
  return match ? Number(match[1]) : id
}

export const banners = [
  { slug: 'gallery', title: 'Галерея', path: '/' },
  { slug: 'landscape', title: 'Заявки', path: '/requests' },
  { slug: 'practice', title: 'Мои занятия', path: '/practice' },
] as const

export function bannerImage(items: Entry[], slot: (typeof banners)[number]['slug']) {
  return items.find((item) => item.kind === 'banner' && item.slug === slot && !item.archived)?.assetId
}
