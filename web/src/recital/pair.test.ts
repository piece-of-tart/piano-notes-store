import { describe, expect, it } from 'vitest'
import { demoId } from '../collections'
import { presets } from '../instrument/keyboard'
import type { Score } from '../shared'
import { pairOptions, pauseMs } from './pair'

const keys = presets[0] // C2–C6
const slot = 180_000
function piece(id: string, changes: Partial<Score> = {}): Score {
  return {
    id,
    workId: 'work-' + id,
    title: id,
    composer: 'Автор',
    arranger: '',
    genres: ['energetic'],
    level: 1,
    price: 0,
    owned: true,
    state: 'published',
    cover: 1,
    pages: 1,
    durationMs: 60_000,
    previewMs: 15_000,
    keyboard: keys,
    reason: '',
    history: [],
    ...changes,
  }
}

const first = piece(demoId(2), {
  title: 'Сады Киото',
  composer: 'Мария Ланская',
  genres: ['minimalism', 'calm', 'bright'],
  level: 1,
  price: 19000,
  owned: false,
  durationMs: 96_000,
  previewMs: 24_000,
  keyboard: { low: 36, high: 74 },
  tonality: 'G',
})

const ids = (options: ReturnType<typeof pairOptions>) => options.map(({ score }) => score.id)
describe('Вторая пьеса к выступлению', () => {
  it('uses the entire paid first performance, including the last millisecond and one pause', () => {
    expect(pauseMs).toBe(15_000)
    const fits = piece('fits', { durationMs: 69_000 })
    const tooLong = piece('too-long', { durationMs: 69_001 })
    expect(ids(pairOptions(first, [tooLong, fits], slot))).toEqual(['fits'])
    expect(pairOptions(first, [fits], slot - 1)).toEqual([])
    expect(pairOptions(first, [fits], first.durationMs + pauseMs)).toEqual([])
    expect(pairOptions(first, [fits], Number.NaN)).toEqual([])
    expect(ids(pairOptions({ ...first, owned: true }, [fits], slot))).toEqual(['fits'])
  })

  it('can exclude the pause or leave extra time between performances', () => {
    const next = piece('second', { durationMs: 84_000 })
    expect(pairOptions(first, [next], slot, keys, 0)).toHaveLength(1)
    expect(pairOptions(first, [next], slot, keys, 1)).toEqual([])
    expect(pairOptions(first, [next], slot, keys, -1)).toEqual([])
    expect(pairOptions(first, [next], slot + 30_000, keys, 30_000)).toHaveLength(1)
    expect(pairOptions(first, [next], slot + 29_999, keys, 30_000)).toEqual([])
  })

  it('keeps only fully accessible, published, free editions at the selected level', () => {
    const items = [
      piece('owned-paid', { price: 100 }),
      piece('locked', { owned: false }),
      piece('unlisted', { state: 'unlisted' }),
      piece('other-level', { level: 2 }),
      piece('short', { excerpt: true }),
      piece('invalid', { durationMs: 0 }),
      piece('fraction', { durationMs: 1.9 }),
      piece('good'),
    ]
    expect(ids(pairOptions(first, items, slot))).toEqual(['good'])
    expect(pairOptions({ ...first, excerpt: true }, items, slot)).toEqual([])
    expect(pairOptions({ ...first, state: 'unlisted' }, items, slot)).toEqual([])
    expect(pairOptions({ ...first, durationMs: -1 }, items, slot)).toEqual([])
  })

  it('checks both ends of both recordings when an instrument is specified', () => {
    const items = [
      piece('high', { keyboard: { low: 37, high: 85 } }),
      piece('low', { keyboard: { low: 35, high: 83 } }),
      piece('unknown', { keyboard: undefined }),
      piece('fits'),
    ]
    expect(ids(pairOptions(first, items, slot, keys))).toEqual(['fits'])
    expect(pairOptions({ ...first, keyboard: undefined }, items, slot, keys)).toEqual([])
    expect(pairOptions(first, items, slot, { low: 37, high: 85 })).toEqual([])
    expect(ids(pairOptions(first, [items[2]], slot))).toEqual(['unknown'])
  })

  it('excludes the same family, reissues and duplicate publications in either direction', () => {
    const version = (id: string) => ({ ...piece(id), original: false })
    const source = { ...first, arrangements: [version('sister')] }
    const items = [
      piece(first.id),
      piece('sister'),
      piece('related', { arrangements: [version(first.id)] }),
      piece('reissue', { workId: first.workId }),
      piece('republished', { title: 'САДЫ   КИОТО', composer: '  мария ланская' }),
      piece('one', { arrangements: [version('two')] }),
      piece('two'),
      piece('one'),
      piece('three', { durationMs: 59_000 }),
    ]
    expect(ids(pairOptions(source, items, slot))).toEqual(['one', 'three'])
    expect(ids(pairOptions(source, [...items].reverse(), slot))).toEqual(['one', 'three'])
  })

  it('uses the strongest contrast first and different composers within a tier, without changing input', () => {
    const handel = piece(demoId(29), {
      title: 'Дерзость',
      composer: 'Георг Фридрих Гендель',
      durationMs: 46_154,
      genres: ['energetic', 'bright', 'classical'],
      tonality: 'Gm',
    })
    const polonaise = piece(demoId(32), {
      composer: 'Неизвестный автор',
      durationMs: 48_000,
      genres: ['dance', 'dramatic', 'classical'],
      tonality: 'Gm',
    })
    const sameCredit = piece('other', {
      composer: polonaise.composer,
      durationMs: 47_000,
      genres: ['dramatic'],
    })
    const minuet = piece(demoId(124), {
      composer: 'Неизвестный автор',
      durationMs: 57_600,
      genres: ['dance', 'bright', 'classical'],
      tonality: 'G',
    })
    const options = [handel, sameCredit, minuet, polonaise]
    const saved = structuredClone(options)
    expect(pairOptions(first, options, slot, keys)).toEqual([
      { score: polonaise, reason: 'Сначала светлая пьеса, затем драматичная' },
      { score: handel, reason: 'Сначала спокойная пьеса, затем энергичная' },
    ])
    expect(options).toEqual(saved)
    expect(ids(pairOptions(first, [minuet, polonaise, sameCredit], slot))).toEqual([
      polonaise.id,
      sameCredit.id,
    ])
  })

  it('describes actual genre, key, authorship or length instead of inventing a mood or tempo', () => {
    const start = piece('start', { genres: ['calm', 'study'], tonality: 'A' })
    const reason = (changes: Partial<Score>) =>
      pairOptions(start, [piece('second', changes)], slot)[0]?.reason
    expect(reason({ genres: ['calm', 'energetic', 'dance'] })).toBe('Сначала этюд, затем танец')
    expect(reason({ genres: [], tonality: 'Am' })).toBe('Ля мажор, затем ля минор')
    expect(reason({ genres: [], tonality: 'F#' })).toBe('Ля мажор, затем фа-диез мажор')
    expect(reason({ genres: [], composer: 'Другая фамилия' })).toBe('Пьеса другого автора')
    expect(reason({ genres: [], durationMs: 30_000 })).toBe('Вторая запись короче первой')
    expect(reason({ genres: ['classical'], composer: 'Неизвестный автор' })).toBeUndefined()
    expect(reason({ genres: ['calm', 'study'] })).toBeUndefined()
  })
})
