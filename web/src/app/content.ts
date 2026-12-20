import { emptyGuideData, type GuideData } from './guides'
import type { Entry } from '../shared/editorial'
import type { Schema } from '../shared/types'

type Source = Schema['EditionSource']
export type Content = {
  items: Entry[]
  guideData?: Partial<GuideData>
  classics: Source[]
  arrangements: (Source & { base: number })[]
}

export let guideData = emptyGuideData
export let entries: Entry[] = []
export let classics: Source[] = []
export let arrangements: Content['arrangements'] = []

// The API owns validation of field limits. At startup check the structures
// needed to index a snapshot before its consumers initialize at module scope.
function readable(item: Entry) {
  if (
    !Number.isInteger(item.assetId) ||
    item.assetId <= 0 ||
    typeof item.title !== 'string' ||
    typeof item.slug !== 'string'
  )
    return false
  switch (item.kind) {
    case 'article':
      return (
        Array.isArray(item.body.numbers) &&
        Array.isArray(item.body.sections) &&
        item.body.sections.every(
          (s) =>
            Array.isArray(s.text) &&
            (!s.source || /^https:\/\//i.test(s.source.url)) &&
            (!s.comparison || Array.isArray(s.comparison.clips)),
        )
      )
    case 'composer':
    case 'cycle':
    case 'collection':
      return Array.isArray(item.body.editions)
    case 'banner':
      return true
    default:
      return false
  }
}

export function installContent(content: Content) {
  const sources = content.classics ?? []
  const versions = content.arrangements ?? []
  const guides = { ...emptyGuideData, ...content.guideData }
  if (
    !Array.isArray(content.items) ||
    !content.items.every(readable) ||
    !Array.isArray(sources) ||
    !sources.every((s) => Number.isInteger(s.number)) ||
    !Array.isArray(versions) ||
    !versions.every((s) => Number.isInteger(s.number) && Number.isInteger(s.base)) ||
    !Object.entries(emptyGuideData).every(([key, fallback]) => {
      const value = guides[key as keyof GuideData]
      return value != null && typeof value === 'object' && Array.isArray(value) === Array.isArray(fallback)
    })
  ) {
    throw new Error('Invalid editorial snapshot')
  }
  entries = content.items.filter((item) => !item.archived)
  guideData = guides
  classics = sources
  arrangements = versions
}
