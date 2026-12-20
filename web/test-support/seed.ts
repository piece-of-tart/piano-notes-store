import { readFileSync } from 'node:fs'
import type { Content } from '../src/app/content'
import type { GuideData } from '../src/app/guides'
import type { Entry } from '../src/shared/editorial'

function read<T>(path: string): T {
  return JSON.parse(readFileSync(new URL('../../seed/' + path, import.meta.url), 'utf8'))
}

export const assets = read<{ id: number; kind: Entry['assetKind'] }[]>('assets.json')
export const guides = read<GuideData>('guides.json')
export const content: Content = {
  items: read<Entry[]>('editorial.json').map((item) => ({
    ...item,
    revision: 1,
    archived: false,
    assetKind: assets.find((a) => a.id === item.assetId)?.kind,
  })),
  classics: read('editions/classical/catalog.json'),
  arrangements: read('editions/arrangements/catalog.json'),
  guideData: guides,
}
export const composers = content.items.filter((item) => item.kind === 'composer')
export const cycles = content.items.flatMap((item) =>
  item.kind === 'cycle'
    ? [
        {
          key: item.slug,
          title: item.title,
          editions: item.body.editions.map((n) => {
            if (typeof n !== 'number') throw new Error('Expected demo edition number')
            return n
          }),
        },
      ]
    : [],
)

export const { classics, arrangements } = content
export const tonalities = read<Record<string, string>>('tonalities.json')
