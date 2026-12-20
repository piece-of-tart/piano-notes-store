import { expect, it } from 'vitest'
import { genreForQuery, genreGroups, genrePairForQuery, genres } from './genres'

it('recognizes every displayed genre and mood, including labels with several words', () => {
  for (const [tag, label] of Object.entries(genres)) {
    expect(genreForQuery(' ' + label.toUpperCase().replaceAll(' ', '  ') + ' ')).toBe(tag)
  }
})

it.each([
  ['Вальсы', 'waltz'],
  ['Этюд', 'study'],
  ['E\u0301tude', 'study'],
  ['прелюдия', 'prelude'],
  ['сонатина', 'sonata'],
  ['рэгтайм', 'ragtime'],
  ['страшная музыка', 'horror'],
  ['спокойная\u00a0музыка', 'calm'],
])('maps the complete query %s to %s', (query, expected) => {
  expect(genreForQuery(query)).toBe(expected)
})

it.each(['', 'Вал', 'Осенний вальс', 'Прелюдия Бах', 'Соната № 2', 'Драма и лирика', 'Этюд до мажор'])(
  'does not discard words or infer a genre from %s',
  (query) => {
    expect(genreForQuery(query)).toBeUndefined()
  },
)

it('recognizes each genre and mood label in either order, including multiword labels', () => {
  for (const form of genreGroups[0].tags) {
    for (const mood of genreGroups[1].tags) {
      expect(genrePairForQuery(genres[form] + ' + ' + genres[mood])).toEqual([form, mood])
      expect(genrePairForQuery(genres[mood] + ' ' + genres[form])).toEqual([form, mood])
    }
  }
})

it.each([
  [' ЛИРИЧЕСКИЙ\u00a0вальс ', 'waltz', 'lyrical'],
  ['вальсы, лирика', 'waltz', 'lyrical'],
  ['спокойный минимализм', 'minimalism', 'calm'],
  ['тревожная прелюдия', 'prelude', 'horror'],
  ['драматические сонаты и сонатины', 'sonata', 'dramatic'],
  ['танцы и светлое', 'dance', 'bright'],
  ['минимализм+хоррор', 'minimalism', 'horror'],
  ['хоррор · классика', 'classical', 'horror'],
  ['Energetic E\u0301tudes', 'study', 'energetic'],
  ['waltz and lyrical', 'waltz', 'lyrical'],
  ['calm classical music', 'classical', 'calm'],
  ['ragtime bright', 'ragtime', 'bright'],
  ['sonatinas + horror', 'sonata', 'horror'],
])('maps the complete phrase %s to a form and a mood', (query, form, mood) => {
  expect(genrePairForQuery(query)).toEqual([form, mood])
})

it.each([
  '',
  'Вальс',
  'Осенний вальс',
  'Лирический вальс Шопена',
  'Бах тревожная прелюдия',
  'Светлая соната № 2',
  'Вальс или драма',
  'Хоррор + минимализм + драма',
  'Драма и лирика',
  'Вальс + танцы',
  'Сонаты и сонатины',
  'waltz ++ calm',
  'not calm classical music',
  'ethereal ragtime',
  'Лирическая фантазия',
])('does not silently discard free text or combine tags in one category for %s', (query) => {
  expect(genrePairForQuery(query)).toBeUndefined()
})
