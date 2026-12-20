import { describe, expect, it } from 'vitest'
import { editionID } from '../shared/editorial'
import { encodeFilters, parseFilters, updateLink } from './query'

describe('Параметры каталога', () => {
  it('очищает неподдерживаемые параметры и повторный жанр', () => {
    const filters = parseFilters(
      '/',
      '?sort=constructor&maxPrice=55&genre=calm&withGenre=calm&page=-2&maxPages=501&maxDuration=901&keys=127-127&level=4',
    )
    expect(filters).toMatchObject({
      sort: 'popular',
      page: 1,
      maxPrice: '',
      genre: 'calm',
      withGenre: '',
      length: {},
      instrument: undefined,
      level: '',
    })
  })

  it('сохраняет фильтры под диалогом и убирает служебные поля API из ссылки', () => {
    const href = 'https://piano.test/?score=abcd#lesson'
    const initial = parseFilters(
      '/',
      '?q=Лес&genre=study&withGenre=calm&sort=duration&maxDuration=900&maxPages=500&complete=true&page=2&maxPrice=0&tonality=C%23m',
    )
    const { catalogQuery, share } = encodeFilters({ ...initial, q: initial.query, keys: '' })
    const params = new URLSearchParams(catalogQuery)
    expect(Object.fromEntries(params)).toMatchObject({
      q: 'Лес',
      sort: 'duration',
      genre: 'study',
      withGenre: 'calm',
      page: '2',
      maxPrice: '0',
      facets: 'true',
      tonalityFacets: 'true',
      maxDuration: '900',
      maxPages: '500',
      complete: 'true',
      tonality: 'C#m',
    })
    const url = new URL(updateLink(href, '/', true, share))
    expect(parseFilters('/', url.search)).toEqual(initial)
    expect(url.searchParams.get('score')).toBe('abcd')
    expect(url.hash).toBe('#lesson')
    expect(url.searchParams.has('facets')).toBe(false)
    expect(url.searchParams.has('limit')).toBe(false)
    expect(updateLink(href, '/library', false, share)).toBe(href)
  })

  it('оставляет подборку на одной странице и в заданном редактором порядке', () => {
    const initial = parseFilters('/', '?collection=waltz&composer=bach&q=ignored&page=2')
    expect(initial).toMatchObject({ query: '', page: 1, profile: undefined, sort: 'selection' })
    const seller = '68217ee0-f63a-4f4e-9f8c-f2a8d20a4685'
    const collection = { ...initial.collection!, editions: [seller, 4] }
    const { catalogQuery, share } = encodeFilters({ ...initial, collection, pageSize: 2, q: '', keys: '' })
    expect(Object.fromEntries(new URLSearchParams(catalogQuery))).toMatchObject({
      ids: seller + ',' + editionID(4),
      sort: 'selection',
      limit: '2',
    })
    expect(updateLink('https://piano.test/?collection=waltz', '/', true, share)).toBe(
      'https://piano.test/?collection=waltz',
    )
  })

  it('в библиотеке из фильтров каталога применяет только режим отображения', () => {
    const filters = parseFilters('/library', '?view=list&composer=bach&genre=calm&page=2')
    expect(filters).toMatchObject({ grid: false, page: 1, genre: '', profile: undefined })
  })
})
