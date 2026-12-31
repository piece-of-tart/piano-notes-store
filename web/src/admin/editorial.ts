import { banners, type Edition, type Entry, type EntryKind } from '../shared/editorial'
import type { Kind } from './media'

export const sectionNames = {
  article: 'Статьи',
  composer: 'Композиторы',
  collection: 'Подборки',
  cycle: 'Циклы',
  banner: 'Баннеры',
} satisfies Record<EntryKind, string>
export const imageKind = {
  article: 'illustration',
  composer: 'portrait',
  collection: 'cover',
  cycle: 'cover',
  banner: 'banner',
} satisfies Record<EntryKind, Kind>

export function publicLink({ kind, slug }: Entry) {
  switch (kind) {
    case 'article':
      return '/journal/' + slug
    case 'composer':
      return '/?composer=' + slug
    case 'banner':
      return banners.find((slot) => slot.slug === slug)?.path ?? '/'
    default:
      return '/?collection=' + slug
  }
}

export function draft(kind: Exclude<EntryKind, 'banner'>, position: number): Entry {
  const base = { slug: '', title: '', position, assetId: 0, revision: 0, archived: false }
  switch (kind) {
    case 'article':
      return {
        ...base,
        kind,
        body: {
          category: 'Практика',
          linkLabel: 'На слух',
          lead: '',
          numbers: [],
          sections: [{ heading: '', text: [''] }],
          alt: '',
          listening: '',
        },
      }
    case 'composer':
      return { ...base, kind, body: { intro: '', editions: [] } }
    default:
      return { ...base, kind, body: { caption: '', description: '', editions: [] } }
  }
}

export function editions(entry: Entry): Edition[] {
  if (entry.kind === 'banner') return []
  return entry.kind === 'article' ? entry.body.numbers : entry.body.editions
}

export function withEditions(entry: Entry, values: Edition[]): Entry {
  if (entry.kind === 'banner') return entry
  if (entry.kind === 'composer') {
    const pick = entry.body.pick
    return {
      ...entry,
      body: { ...entry.body, editions: values, pick: pick && values.includes(pick) ? pick : values[0] },
    }
  }
  if (entry.kind === 'article') {
    const sections = entry.body.sections.map((s) =>
      s.edition && !values.includes(s.edition) ? { ...s, edition: undefined, listen: undefined } : s,
    )
    return { ...entry, body: { ...entry.body, numbers: values, sections } }
  }
  return { ...entry, body: { ...entry.body, editions: values } }
}

export function move<T>(items: T[], index: number, step: -1 | 1) {
  const to = index + step
  if (to < 0 || to >= items.length) return items
  const next = [...items]
  next.splice(to, 0, ...next.splice(index, 1))
  return next
}

// Keep lesson and comparison metadata while stripping the read-only asset
// kind, which the API derives from the selected image on every read.
export function publication(entry: Entry) {
  const { kind, slug, title, assetId, revision, archived, position } = entry
  const body =
    entry.kind === 'article'
      ? {
          ...entry.body,
          sections: entry.body.sections.map((section) => {
            const text = section.text.map((line) => line.trim()).filter(Boolean)
            if (!text.length || text.some((line) => line.length > 8000)) {
              throw new Error(
                'Добавьте в каждый раздел хотя бы один абзац. В абзаце может быть до 8000 символов.',
              )
            }
            return { ...section, text }
          }),
        }
      : entry.body
  return { kind, slug, title, assetId, revision, archived, position, body }
}

// These are the only banner slots consumed by the storefront. An empty
// installation can populate them without running the demo import.
export function bannerSlots(items: Entry[]): Entry[] {
  return banners.map(
    ({ slug, title }, position) =>
      items.find((item) => item.kind === 'banner' && item.slug === slug) ?? {
        kind: 'banner',
        slug,
        position,
        title,
        assetId: 0,
        revision: 0,
        archived: false,
        body: {},
      },
  )
}
