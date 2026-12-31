import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { demoId } from '../collections'
import type { Score } from '../shared'
import { CollectionReading } from './CollectionReading'
import { stories } from './articles'
import { headlines } from './previews'

function piece(n: number | string, overrides: Partial<Score> = {}): Score {
  return {
    id: demoId(n),
    workId: demoId(n),
    title: 'Пьеса ' + n,
    composer: 'Композитор',
    arranger: '',
    genres: ['classical'],
    level: 1,
    price: 0,
    cover: 1,
    pages: 1,
    durationMs: 30000,
    previewMs: 15000,
    state: 'published',
    reason: '',
    history: [],
    owned: true,
    ...overrides,
  }
}

function render(...items: Score[]) {
  return renderToStaticMarkup(<CollectionReading items={items} go={() => {}} />)
}

it('рекомендует только практические материалы из компактного индекса', () => {
  const practice = headlines.filter((s) => s.linkLabel === 'Практика')
  expect(practice.map((s) => s.slug)).toEqual(
    stories.filter((s) => s.category === 'Практика').map((s) => s.slug),
  )
  for (const story of practice) {
    const html = render(...story.numbers.map((n) => piece(n)))
    expect(html).toContain('href="/journal/' + story.slug + '"')
  }
  expect(render(piece(21), piece(45), piece(71))).toBe('')
})

it('не подменяет недоступные издания соседним уровнем или одноимённой пьесой', () => {
  const original = piece(18)
  const other = { ...original, id: 'another-id', arrangements: [{ ...original, original: true }] }
  expect(render()).toBe('')
  expect(
    render(other, piece(14, { price: 500 }), piece(26, { state: 'unlisted' }), piece(38, { owned: false })),
  ).toBe('')
})

it('выбирает одну статью по числу совпадений, не зависит от порядка выдачи и не считает повторы', () => {
  const a = piece(106)
  const b = piece(107)
  const c = piece(19)
  expect(render(a, b, c)).toBe(render(c, b, a, c))
  const html = render(a, b, c)
  expect(html).toContain('2 из 3 пьес')
  expect(html).toContain('href="/journal/petzold"')
  expect(html).not.toContain('href="/journal/schumann"')
  expect(render(c, a)).toBe(render(a, c))
})

it('при единственном совпадении указывает именно пьесу и учитывает точный уровень', () => {
  const html = render(piece(103, { title: 'В пещере горного короля' }), piece(49))
  expect(html).toContain('«В пещере горного короля»')
  expect(html).toContain('href="/journal/grieg"')
  expect(html).not.toContain('/journal/door')
})
