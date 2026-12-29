import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { demoId } from '../collections'
import { presets } from '../instrument/keyboard'
import type { Score } from '../shared'
import { firstPieces } from './choices'

const source = new URL('../../../internal/media/classical/catalog.json', import.meta.url)
const classics: (Pick<Score, 'title' | 'composer' | 'level'> & { number: number })[] = JSON.parse(
  readFileSync(source, 'utf8'),
)
const keys = presets[0]
function edition(number: number, patch: Partial<Score> = {}): Score {
  const { title, composer, level } = classics.find((piece) => piece.number === number)!
  return {
    id: demoId(number),
    workId: demoId(number),
    title,
    composer,
    level,
    price: 0,
    owned: true,
    state: 'published',
    cover: 1,
    pages: 1,
    durationMs: 40000,
    previewMs: 10000,
    keyboard: keys,
    genres: ['dance'],
    arranger: '',
    reason: '',
    history: [],
    ...patch,
  }
}

it('offers only the three checked duets, in teaching order even when the server sorts by ID', () => {
  const items = [106, 107, 108, 108, 23].map((n) => edition(n))
  const { choices } = firstPieces(items, keys)
  expect(choices.map(({ id }) => id)).toEqual([106, 108, 107].map(demoId))
  expect(new Set(choices.map(({ goal }) => goal)).size).toBe(3)
})

it('does not offer an unavailable edition, a replacement or a broken duet', () => {
  for (const patch of [
    { state: 'unlisted' },
    { price: 15000 },
    { owned: false },
    { level: 2 },
    { id: 'other' },
    { title: 'Другая пьеса' },
    { excerpt: true },
    { pages: 2 },
    { keyboard: undefined },
    { durationMs: 11999 },
  ] satisfies Partial<Score>[]) {
    expect(firstPieces([edition(108, patch)], keys).available).toHaveLength(0)
  }
})

it('distinguishes an empty release list from an instrument missing either end of the range', () => {
  const items = [
    edition(106, { keyboard: { low: 35, high: 70 } }),
    edition(107, { keyboard: { low: 40, high: 85 } }),
    edition(108),
  ]
  const { available, choices } = firstPieces(items, keys)
  expect(available).toHaveLength(3)
  expect(choices.map(({ id }) => id)).toEqual([demoId(108)])
  expect(firstPieces(items, { low: 48, high: 72 }).choices).toEqual([])
  expect(firstPieces([], keys).available).toEqual([])
})
