import { assets } from '../../test-support/seed'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { demoId } from '../collections'
import { cycles } from '../cycles'
import { stories } from '../journal/articles'
import { authorsOf, portraits, profiles } from './profiles'

type Credit = { composer: string }
type Edition = Credit & { number: number }
function catalog<T>(folder: string): T[] {
  const file = new URL('../../../seed/editions/' + folder + '/catalog.json', import.meta.url)
  return JSON.parse(readFileSync(file, 'utf8'))
}

const studio = catalog<Credit>('scores').map((item, index) => ({ ...item, number: index + 1 }))
const classics = catalog<Edition>('classical')
const arrangements = catalog<Edition & { base: number }>('arrangements')
const editions = new Map([...studio, ...classics, ...arrangements].map((s) => [s.number, s.composer]))

function keys(n: number | string) {
  if (typeof n !== 'number') throw new Error('Expected seed edition number')
  return authorsOf({ id: demoId(n), composer: editions.get(n)! }).map((p) => p.key)
}

describe('Страницы авторов', () => {
  it('сверяет каждое известное авторство по изданию, включая соавторов и все учебные версии', () => {
    expect(editions.size).toBe(studio.length + classics.length + arrangements.length)
    const known = [...editions].filter(([, name]) => name !== 'Неизвестный автор')
    expect(new Set(profiles.flatMap((p) => p.editions))).toEqual(new Set(known.map(([n]) => n)))
    for (const [n, composer] of editions) {
      const expected = composer === 'Неизвестный автор' ? [] : composer.split(' и ')
      expect(
        authorsOf({ id: demoId(n), composer }).map((p) => p.name),
        String(n),
      ).toEqual(expected)
    }
    for (const s of arrangements) expect(keys(s.number)).toEqual(keys(s.base))
    expect(keys(117)).toEqual(['joplin', 'hayden'])
    expect(keys(90)).toEqual(['haydn'])
    expect(keys(2)).toEqual(['lanskaya'])
    expect(keys(125)).toEqual(['handel'])
    expect(keys(127)).toEqual(['czerny'])
    expect(keys(232)).toEqual(['scarlatti'])
    expect(keys(233)).toEqual(['cpe-bach'])
    expect(keys(234)).toEqual(['clementi'])
    expect(keys(235)).toEqual(['brahms'])
    expect(keys(42)).toEqual(['brahms'])
    for (const n of [123, 124, 126]) expect(keys(n)).toEqual([])
  })

  it('не приписывает страницу однофамильцу, чужой версии или одному из двух соавторов', () => {
    const beethoven = editions.get(13)!
    expect(authorsOf({ id: 'seller-edition', composer: beethoven })).toEqual([])
    expect(authorsOf({ id: demoId(14), composer: beethoven })).toEqual([])
    expect(authorsOf({ id: demoId(117), composer: 'Скотт Джоплин' })).toEqual([])
    expect(authorsOf({ id: demoId(106), composer: 'Иоганн Себастьян Бах' })).toEqual([])
    expect(authorsOf({ id: demoId(233), composer: 'Иоганн Себастьян Бах' })).toEqual([])
    expect(authorsOf({ id: demoId(86), composer: 'Карл Филипп Эмануэль Бах' })).toEqual([])
  })

  it('показывает в начале страницы трио Генделя и восьмитактовое упражнение Черни', () => {
    expect(profiles.find((p) => p.key === 'handel')?.pick).toBe(125)
    expect(profiles.find((p) => p.key === 'czerny')?.pick).toBe(127)
    const studies = cycles.find((c) => c.key === 'czerny-etudes')!
    expect(studies.editions).toEqual([40, 52, 67, 83, 193, 194, 195, 196, 197, 198])
  })

  it('в указателе шесть портретов и разные обложки для всех остальных авторов', () => {
    const illustrated = profiles.filter((p) => !portraits.includes(p.key))
    expect(portraits).toHaveLength(6)
    expect(illustrated).toHaveLength(profiles.length - portraits.length)
    expect(new Set(illustrated.map((p) => p.cover)).size).toBe(illustrated.length)
  })

  it('проверяет адреса, обложки, редакционный выбор и ссылки на статьи', () => {
    const names = new Set([...editions.values()].flatMap((name) => name.split(' и ')))
    names.delete('Неизвестный автор')
    expect(profiles).toHaveLength(names.size)
    expect(new Set(profiles.map((p) => p.key)).size).toBe(profiles.length)
    expect(new Set(profiles.map((p) => p.name))).toEqual(names)
    for (const profile of profiles) {
      expect(profile.key).toMatch(/^[a-z]+(?:-[a-z]+)*$/)
      expect(profile.intro.trim().length).toBeGreaterThan(0)
      expect(profile.intro.length).toBeLessThanOrEqual(180)
      expect(assets.find((a) => a.id === profile.cover)?.kind).toBe(
        portraits.includes(profile.key) ? 'portrait' : 'cover',
      )
      expect(new Set(profile.editions).size).toBe(profile.editions.length)
      expect(keys(profile.pick)).toContain(profile.key)
      if (profile.journal) {
        const story = stories.find((story) => '/journal/' + story.slug === profile.journal)
        expect(story?.numbers).toContain(profile.pick)
      }
    }
  })

  it('различает авторов в сборниках, включая тетрадь с анонимными пьесами', () => {
    const credits: Record<string, string[]> = {
      wtc: ['bach'],
      'bwv-849': ['bach'],
      'bach-inventions': ['bach'],
      'peer-gynt': ['grieg'],
      'childrens-album': ['tchaikovsky'],
      'first-minuets': ['mozart', 'petzold'],
      'dance-steps': ['petzold', 'handel'],
      aylesford: ['handel'],
      pathetique: ['beethoven'],
      'beethoven-op-49': ['beethoven'],
      'sonata-finales': ['beethoven', 'chopin'],
      'joplin-rags': ['joplin', 'hayden'],
      kinderszenen: ['schumann'],
      impromptus: ['schubert'],
      'chopin-etudes': ['chopin'],
      'czerny-821': ['czerny'],
      'czerny-etudes': ['czerny'],
      'burgmuller-etudes': ['burgmuller'],
      'anna-magdalena': [],
      'bach-notebooks': ['bach'],
      'haydn-sonatas': ['haydn'],
      'kuhlau-op-20': ['kuhlau'],
      'mozart-kv457': ['mozart'],
      'beethoven-op-79': ['beethoven'],
      'schubert-d935': ['schubert'],
      'beethoven-op-10-2': ['beethoven'],
      'beethoven-op-78': ['beethoven'],
      'beethoven-op-90': ['beethoven'],
      'beethoven-op-2-1': ['beethoven'],
      'beethoven-op-10-1': ['beethoven'],
      'beethoven-op-31-2': ['beethoven'],
      'beethoven-variations': ['beethoven'],
    }
    expect(cycles.map((c) => c.key).sort()).toEqual(Object.keys(credits).sort())
    for (const cycle of cycles) {
      expect(new Set(cycle.editions.flatMap(keys)), cycle.key).toEqual(new Set(credits[cycle.key]))
    }
  })
})
