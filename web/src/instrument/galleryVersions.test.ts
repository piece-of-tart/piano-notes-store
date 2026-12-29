import { expect, it } from 'vitest'
import type { Score } from '../shared'
import { demoId } from '../collections'
import { galleryVersions } from './galleryVersions'

function pair(primary: string, easy: string) {
  const arrangements = [primary, easy].map((id, i) => ({
    id,
    level: 2 - i,
    price: 0,
    original: i === 0,
    durationMs: 60000,
    pages: 2,
    arranger: '',
  }))
  return arrangements.map((edition): Score => ({
    ...edition,
    workId: edition.id,
    genres: [],
    cover: 1,
    previewMs: 12000,
    reason: '',
    history: null,
    arrangements,
    composer: 'A',
    title: 'T',
    state: 'published',
    owned: true,
  }))
}
it('uses only mutually linked published siblings and the exact access returned for each one', () => {
  const [primary, easy] = pair('x', 'y')
  const paid = { ...primary, price: 20000, owned: false }
  const listings = [paid, easy].map(({ id, price, level, durationMs, pages, arranger }, i) => ({
    id,
    price,
    level,
    durationMs,
    pages,
    arranger,
    original: i === 0,
  }))
  const fresh = [
    { ...paid, arrangements: listings },
    { ...easy, arrangements: listings },
  ]
  const rows = galleryVersions(primary, fresh)
  expect(rows.map((r) => r.score.id)).toEqual(['y', 'x'])
  expect(rows[1].score).toBe(fresh[0])
  expect(rows[1].score.owned).toBe(false)
  expect(rows.every((r) => r.openings && !r.theme)).toBe(true)
  expect(galleryVersions(primary, [primary])).toEqual([])
  expect(galleryVersions(primary, [easy])).toEqual([])
  expect(galleryVersions(primary, [primary, { ...easy, state: 'unlisted' }])).toEqual([])
  expect(galleryVersions(primary, [primary, { ...easy, arrangements: undefined }])).toEqual([])
  expect(galleryVersions(primary, [primary, { ...easy, level: 3 }])).toEqual([])
})
it('uses the same theme only for a complete match to the known timeline', () => {
  const [primary, easy] = pair(demoId(13), demoId(101))
  const rows = galleryVersions(primary, [primary, easy])
  expect(rows.map((r) => r.theme?.end)).toEqual([15652, 10000])
  const renamed = galleryVersions(primary, [primary, { ...easy, title: 'Other' }])
  expect(renamed).toHaveLength(2)
  expect(renamed.every((r) => !r.openings && !r.theme)).toBe(true)
  const changed = galleryVersions(primary, [primary, { ...easy, owned: false }])
  expect(changed.every((r) => !r.theme && !r.openings)).toBe(true)
})
