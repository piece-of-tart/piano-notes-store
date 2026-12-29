import { expect, it } from 'vitest'
import { genreGroups } from '../genres'
import { applyLabel, moodContext, moodQuery, moods } from './moods'

it('reserves one slot for an audible mood without silently replacing a form', () => {
  const [forms, group] = genreGroups
  expect(moods.map((m) => m.tag).sort()).toEqual([...group.tags].sort())
  expect(moodContext('', '')).toEqual({ fixed: '', active: '', choose: false, reverse: false })
  for (const active of group.tags) {
    expect(moodContext(active, '')).toMatchObject({ fixed: '', active, choose: false })
    for (const fixed of forms.tags) {
      expect(moodContext(fixed, '')).toMatchObject({ fixed, active: '', choose: false })
      expect(moodContext(fixed, active)).toEqual({ fixed, active, choose: false, reverse: false })
      expect(moodContext(active, fixed)).toEqual({ fixed, active, choose: false, reverse: true })
    }
  }
  expect(moodContext('dramatic', 'horror')).toEqual({
    fixed: 'dramatic',
    active: 'horror',
    choose: false,
    reverse: false,
  })
  expect(moodContext('classical', 'waltz')).toMatchObject({ choose: true })
})

it('queries once for every mood over the same filtered catalog, outside pagination', () => {
  const filters = {
    q: 'до минор',
    level: '3',
    maxPrice: '0',
    keys: '21-108',
    arranged: 'true',
    maxDuration: '300',
    maxPages: '3',
    complete: 'true',
    tonality: 'Cm',
    composer: 'bach',
    ids: 'aaa,bbb',
    sort: 'selection',
  }
  const query = new URLSearchParams({
    ...filters,
    page: '7',
    limit: '12',
    genre: 'horror',
    withGenre: 'study',
    tonalityFacets: 'true',
  }).toString()
  const common = { ...filters, page: '1', limit: '1', facets: 'true', moodExamples: 'true' }
  expect(Object.fromEntries(new URLSearchParams(moodQuery(query, 'study')))).toEqual({
    ...common,
    genre: 'study',
  })
  expect(Object.fromEntries(new URLSearchParams(moodQuery(query, '')))).toEqual(common)
})

it('inflects the number of matching pieces', () => {
  expect([1, 2, 5, 11, 12, 21, 24].map(applyLabel)).toEqual([
    'Показать 1 пьесу',
    'Показать 2 пьесы',
    'Показать 5 пьес',
    'Показать 11 пьес',
    'Показать 12 пьес',
    'Показать 21 пьесу',
    'Показать 24 пьесы',
  ])
})
