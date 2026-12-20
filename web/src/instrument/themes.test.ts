import { expect, it } from 'vitest'
import { demoId } from '../collections'
import type { Score } from '../shared'
import { matchThemes, themeVersions } from './themes'
import { guideData } from '../app/content'
const cues = guideData.themeCues
import originals from '../../../seed/editions/classical/catalog.json'
import studies from '../../../seed/editions/arrangements/catalog.json'

const editions = cues.map(({ number, end }) => {
  const score = [...originals, ...studies].find((d) => d.number === number)!
  return {
    ...score,
    id: demoId(number),
    owned: true,
    price: 0,
    state: 'published',
    durationMs: end + 10000,
  } as unknown as Score
})

it.each([
  [13, 101],
  [16, 128],
  [19, 129],
  [34, 130],
  [18, 102, 103],
  [22, 104, 105],
])('matches the right phrase from every entry point for %i', (...numbers) => {
  const items = editions.filter((s) => numbers.map(demoId).includes(s.id))
  const ids = [...items].sort((a, b) => a.level - b.level).map((s) => s.id)
  for (const s of items) {
    const score = {
      ...s,
      arrangements: items.map((item) => ({ ...item, original: item.id === demoId(numbers[0]) })),
    }
    const matches = matchThemes(score, [...editions].reverse())
    expect(matches.map((c) => c.score.id)).toEqual(ids)
    for (const cue of matches) {
      expect(cue.hint.length).toBeGreaterThan(30)
      expect(cue.start).toBeGreaterThanOrEqual(0)
      expect(cue.end).toBeLessThan(cue.score.durationMs)
    }
  }
})

it('excludes unavailable or mismatched recordings even if their title is unchanged', () => {
  const all = editions.map((item) => ({ ...item, original: false }))
  const root = { ...editions.find((item) => item.id === demoId(22))!, arrangements: all }
  const sibling = editions.find((item) => item.id === demoId(105))!
  const invalid: Partial<Score>[] = [
    { price: 1 },
    { owned: false },
    { id: demoId(103) },
    { id: 'other' },
    { state: 'unlisted' },
    { level: 1 },
    { durationMs: sibling.durationMs + 1 },
    { composer: 'Другой' },
    { title: 'Другое' },
  ]
  for (const changes of invalid) {
    expect(matchThemes(root, [{ ...sibling, ...changes }])).toEqual([])
  }
  expect(themeVersions({ ...root, state: 'unlisted' })).toEqual([])
  expect(themeVersions({ ...root, id: 'other' })).toEqual([])
  expect(themeVersions({ ...root, price: 100 })).toEqual([])
  expect(themeVersions({ ...root, arrangements: all.filter((s) => s.id !== root.id) })).toEqual([])
})
