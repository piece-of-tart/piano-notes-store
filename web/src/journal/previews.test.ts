import { describe, expect, it } from 'vitest'
import { demoId } from '../collections'
import { cycles } from '../cycles'
import { scene, stories } from './articles'
import { connectsStory, featured, headlines, journalTitle, storiesForScore } from './previews'

describe('Анонсы журнала', () => {
  it('сохраняет порядок и заголовки всех маршрутов до загрузки текстов', () => {
    expect(headlines.map((s) => s.slug)).toEqual(stories.map((s) => s.slug))
    expect(new Set(headlines.map((s) => s.slug)).size).toBe(stories.length)
    for (const story of stories) expect(journalTitle('/journal/' + story.slug)).toBe(story.title)
    expect(journalTitle('/journal')).toBe('Журнал')
    expect(journalTitle('/journal/missing')).toBe('Журнал')
  })

  it('берёт на полку только первые три анонса с актуальным временем чтения', () => {
    expect(featured.map((s) => s.slug)).toEqual(stories.slice(0, 3).map((s) => s.slug))
    expect(featured[0].slug).toBe('door')
    for (const [index, preview] of featured.entries()) {
      expect(preview).not.toHaveProperty('sections')
      const story = stories[index]
      const words = [story.lead, ...story.sections.flatMap((s) => s.text)].join(' ').split(/\s+/)
      expect(preview.minutes, story.title).toBe(Math.ceil(words.length / 165))
    }
  })
})

describe('Из нот в журнал', () => {
  it('связывает обе стороны по одному списку изданий, включая все примеры в статье', () => {
    expect(headlines.find((story) => story.slug === 'door')!.numbers).toEqual(
      scene.map(({ edition }) => edition),
    )
    for (const story of stories) {
      const path = '/journal/' + story.slug
      expect(new Set(story.numbers).size).toBe(story.numbers.length)
      for (const { edition, comparison } of story.sections) {
        if (edition) expect(story.numbers).toContain(edition)
        if (comparison) {
          expect(story.numbers).toContain(comparison.edition)
          for (const clip of comparison.clips) {
            if (clip.edition) expect(story.numbers).toContain(clip.edition)
          }
        }
      }
      for (const number of story.numbers) {
        const id = demoId(number)
        expect(connectsStory(path, id)).toBe(true)
        expect(storiesForScore(id, '/').map((s) => s.slug)).toContain(story.slug)
        expect(storiesForScore(id, path).map((s) => s.slug)).not.toContain(story.slug)
      }
    }
  })

  it('открывает сборник из статьи и сохраняет порядок упражнений в «Детском альбоме»', () => {
    for (const story of stories) {
      if (!story.collection) continue
      const cycle = cycles.find((c) => c.key === story.collection?.key)
      expect(cycle, story.slug).toBeDefined()
      expect(story.collection.label.trim()).not.toBe('')
    }
    const album = stories.find((story) => story.slug === 'childrens-album')!
    expect(album.collection?.key).toBe('childrens-album')
    expect(album.art).toBe(cycles.find((c) => c.key === album.collection?.key)?.cover)
    expect(album.sections.filter((s) => s.listen).map((s) => s.edition)).toEqual(album.numbers)
    expect(album.numbers).toEqual([14, 26, 38])
  })

  it('показывает практику перед подборками и не переносит материал на соседний уровень', () => {
    const links = (number: number, path = '/') => storiesForScore(demoId(number), path).map((s) => s.slug)
    expect(links(19)).toEqual(['schumann', 'door', 'tuner'])
    expect(links(19, '/journal/schumann')).toEqual(['door', 'tuner'])
    expect(links(129)).toEqual(['schumann'])
    expect(links(103)).toEqual(['grieg', 'door'])
    expect(links(18)).toEqual(['grieg', 'horror-2026'])
    expect(links(102)).toEqual(['grieg'])
    expect(links(22)).toEqual(['ragtime', 'tuner'])
    expect(links(105)).toEqual(['ragtime'])
    expect(links(106, '/journal/petzold')).toEqual([])
  })

  it('отклоняет посторонние маршруты и неполные номера', () => {
    for (const path of [
      '/journal',
      '/journal/grieg?score=x',
      '/journal/grieg#notes',
      '/journal/../journal/grieg',
      'https://example.org/journal/grieg',
      '/journal/Grieg',
    ]) {
      expect(connectsStory(path, demoId(103))).toBe(false)
    }
    for (const id of ['103', 'seller-' + demoId(103), demoId(103) + '-new', demoId(19), '']) {
      expect(connectsStory('/journal/grieg', id)).toBe(false)
    }
  })
})
