import { assets } from '../test-support/seed'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { cycles } from './cycles'
import { commonCycle, inProgramOrder } from './CycleShelf'
import { Cover, type Score } from './shared'
import { demoId } from './collections'
import { handChannels, supportsHands } from './player/practice'

type Edition = {
  number: number
  mutopia: number
  composer: string
  title: string
  source: string
  level: number
}
const catalog: Edition[] = JSON.parse(
  readFileSync(new URL('../../seed/editions/classical/catalog.json', import.meta.url), 'utf8'),
)
const editions = new Map<number | string, Edition>(catalog.map((score) => [score.number, score]))

// Use the source IDs printed in the scores as an independent reference.
// The storefront number of each edition must resolve to the right source.
const joplin = 'Скотт Джоплин'
const petzold = 'Кристиан Петцольд'
const anonymous = 'Неизвестный автор'
const handel = 'Георг Фридрих Гендель'
const beethoven = 'Людвиг ван Бетховен'
const sources: Record<string, [composer: string | string[], ...mutopia: number[]]> = {
  wtc: [
    'Иоганн Себастьян Бах',
    550,
    561,
    569,
    562,
    596,
    1496,
    538,
    988,
    563,
    597,
    1791,
    545,
    546,
    963,
    964,
    806,
    805,
    1045,
    1375,
  ],
  'bwv-849': ['Иоганн Себастьян Бах', 562, 596],
  'bach-inventions': ['Иоганн Себастьян Бах', 58, 70, 67, 55, 73, 61, 62, 71, 59, 72, 68],
  'peer-gynt': ['Эдвард Григ', 246, 1888],
  'childrens-album': ['Пётр Чайковский', 2032, 1806, 2080],
  'first-minuets': [['Вольфганг Амадей Моцарт', petzold, petzold], 1770, 75, 76],
  'dance-steps': [
    [petzold, petzold, anonymous, anonymous, handel, handel, anonymous],
    75,
    76,
    74,
    77,
    157,
    158,
    79,
  ],
  aylesford: [
    handel,
    149,
    150,
    151,
    152,
    153,
    154,
    155,
    156,
    157,
    158,
    160,
    161,
    162,
    163,
    164,
    165,
    166,
    167,
    168,
    169,
  ],
  pathetique: [beethoven, 299, 295, 296],
  'beethoven-op-49': [beethoven, 912, 913, 776, 777],
  'sonata-finales': [
    [beethoven, beethoven, beethoven, beethoven, 'Фридерик Шопен'],
    913,
    777,
    296,
    937,
    1727,
  ],
  'joplin-rags': [
    [joplin, joplin, 'Скотт Джоплин и Скотт Хейден', joplin, joplin, joplin, joplin, joplin],
    23,
    335,
    465,
    263,
    275,
    467,
    1899,
    482,
  ],
  kinderszenen: ['Роберт Шуман', 354, 372, 504],
  impromptus: ['Франц Шуберт', 1192, 1551, 1193, 1552],
  'chopin-etudes': ['Фридерик Шопен', 914, 508, 926, 484, 743, 757],
  'czerny-821': [
    'Карл Черни',
    2060,
    2061,
    2062,
    2063,
    2066,
    2067,
    2068,
    2069,
    2072,
    2073,
    2076,
    2077,
    2078,
    2079,
    2081,
    2082,
    2083,
    2084,
    2085,
  ],
  'czerny-etudes': ['Карл Черни', 2146, 2147, 2148, 2149, 2150, 2151, 2152, 2153, 2154, 2177],
  'burgmuller-etudes': [
    'Фридрих Бургмюллер',
    202,
    203,
    218,
    219,
    214,
    215,
    216,
    217,
    220,
    221,
    222,
    223,
    224,
    225,
    227,
    228,
    229,
    230,
  ],
  'anna-magdalena': [anonymous, 74, 77, 1013, 1014, 1016, 1612, 1613, 79, 1614, 1615],
  'bach-notebooks': ['Иоганн Себастьян Бах', 66, 69, 63, 1010, 1616],
  'haydn-sonatas': ['Йозеф Гайдн', 185, 186, 187, 210, 211, 212],
  'kuhlau-op-20': ['Фридрих Кулау', 232, 233, 234],
  'mozart-kv457': ['Вольфганг Амадей Моцарт', 356, 357, 358],
  'beethoven-op-79': [beethoven, 955, 956, 957],
  'schubert-d935': ['Франц Шуберт', 1194, 1195, 1721, 1689],
  'beethoven-op-10-2': [beethoven, 992, 993, 994],
  'beethoven-op-78': [beethoven, 1137, 1161],
  'beethoven-op-90': [beethoven, 906, 909],
  'beethoven-op-2-1': [beethoven, 1211, 1276, 1277],
  'beethoven-op-10-1': [beethoven, 778, 779],
  'beethoven-op-31-2': [beethoven, 1509, 1510],
  'beethoven-variations': [beethoven, 934, 1024],
}

it('keeps stable links to all cycles and unique edition numbers in the source catalog', () => {
  expect(cycles.map((cycle) => cycle.key).sort()).toEqual(Object.keys(sources).sort())
  expect(cycles.slice(0, 4).map((cycle) => cycle.key)).toEqual([
    'wtc',
    'bwv-849',
    'peer-gynt',
    'childrens-album',
  ])
  expect(editions.size).toBe(catalog.length)
})

it.each(cycles)('$key selects the published scores in musical order', (cycle) => {
  const [composer, ...ordered] = sources[cycle.key]
  // One programme is played from a single result even when the shelf spans several requests.
  expect(cycle.editions.length).toBeLessThanOrEqual(100)
  expect(new Set(cycle.editions).size).toBe(cycle.editions.length)
  const scores = cycle.editions.map((id) => editions.get(id))
  expect(scores.map((score) => score?.mutopia)).toEqual(ordered)
  expect(scores.map((score) => score?.composer)).toEqual(
    Array.isArray(composer) ? composer : ordered.map(() => composer),
  )
})

it('uses upper voice 1 and lower voice 2 throughout the two-part inventions', () => {
  const inventions = cycles.find((c) => c.key === 'bach-inventions')!
  for (const id of inventions.editions.map(demoId)) {
    expect(supportsHands(id)).toBe(true)
    expect(handChannels(id)).toEqual({ right: 1, left: 2 })
  }
})

it('keeps the distinct hand channels of BWV 928 in the Bach family notebooks', () => {
  const notebooks = cycles.find((c) => c.key === 'bach-notebooks')!
  for (const n of notebooks.editions) {
    expect(supportsHands(demoId(n))).toBe(true)
    expect(handChannels(demoId(n))).toEqual(n === 176 ? { right: 0, left: 1 } : { right: 1, left: 2 })
  }
})

it('offers separate hands for the additional Czerny and Chopin études', () => {
  for (const n of [193, 194, 195, 196, 197, 198, 199, 200]) {
    expect(supportsHands(demoId(n))).toBe(true)
    expect(handChannels(demoId(n))).toEqual({ right: 0, left: 1 })
  }
})

it('offers separate hands for all three difficulty levels of the Aylesford pieces', () => {
  const { editions: ids } = cycles.find((c) => c.key === 'aylesford')!
  expect(new Set(ids.map((n) => editions.get(n)!.level))).toEqual(new Set([1, 2, 3]))
  expect(ids.every((n) => supportsHands(demoId(n)))).toBe(true)
})

it('orders the Joplin program by source year and credits Hayden', () => {
  const program = cycles.find((cycle) => cycle.key === 'joplin-rags')
  const dates = program?.editions.map((id) => editions.get(id)?.source.match(/\d{4}/)?.[0])
  expect(dates).toEqual(['1899', '1901', '1901', '1902', '1907', '1908', '1908', '1909'])
  expect(program?.description).toContain('Скоттом Хейденом')
})

it('после первых менуэтов продолжает танцевальный шаг и сохраняет порядок номеров BWV в тетради', () => {
  const first = cycles.find((c) => c.key === 'first-minuets')!
  const dances = cycles.find((c) => c.key === 'dance-steps')!
  const notebook = cycles.find((c) => c.key === 'anna-magdalena')!
  expect(dances.editions.slice(0, 2)).toEqual(first.editions.slice(-2))
  expect(dances.editions.map((n) => editions.get(n)!.level)).toEqual([1, 1, 1, 1, 1, 2, 2])
  expect(dances.editions.filter((n) => notebook.editions.includes(n))).toEqual([123, 124, 126])
  expect(notebook.editions.map((n) => editions.get(n)!.title.split('BWV Anh. ')[1])).toEqual([
    '113',
    '116',
    '117a',
    '118',
    '119',
    '120',
    '121',
    '126',
    '127',
    '128',
  ])
})

it('plays the BWV 849 prelude before its separate fugue in both selections', () => {
  for (const key of ['wtc', 'bwv-849']) {
    const cycle = cycles.find((item) => item.key === key)
    const titles = cycle?.editions.map((id) => editions.get(id)?.title)
    const prelude = 'Прелюдия до-диез минор, BWV 849'
    const start = titles?.indexOf(prelude) ?? -1
    expect(start).toBeGreaterThanOrEqual(0)
    expect(titles?.[start + 1]).toBe('Фуга до-диез минор, BWV 849')
  }
})

it('plays only complete BWV pairs, in musical order even for reversed search results', () => {
  const score = (number: number) => ({ id: demoId(number) }) as Score
  for (const [bwv, prelude, fugue] of [
    [848, 68, 208],
    [849, 86, 74],
    [851, 56, 209],
    [853, 210, 211],
    [855, 212, 213],
    [856, 214, 215],
    [861, 216, 217],
    [862, 218, 219],
  ]) {
    const items = [score(fugue), score(prelude)]
    const cycle = commonCycle(items)!
    expect(cycle.key).toBe(bwv === 849 ? 'bwv-849' : 'wtc')
    const program = inProgramOrder(cycle, items)!
    expect(program.label).toBe('Слушать обе части')
    expect(program.items).toEqual([items[1], items[0]])
    expect(inProgramOrder(cycle, [items[0]])).toBeUndefined()
  }
  const unrelated = [score(56), score(208)]
  expect(inProgramOrder(commonCycle(unrelated)!, unrelated)).toBeUndefined()
})

it('keeps printed movement numbers and names the missing part in each Beethoven selection', () => {
  for (const [key, parts, missing] of [
    ['beethoven-op-2-1', ['I', 'III', 'IV'], 'II'],
    ['beethoven-op-10-1', ['I', 'III'], 'II'],
    ['beethoven-op-31-2', ['I', 'II'], 'III'],
  ] as const) {
    const cycle = cycles.find((c) => c.key === key)!
    expect(cycle.movements).toBe(true)
    expect(cycle.caption).toContain('без ' + missing + ' части')
    expect(cycle.editions.map((n) => editions.get(n)!.title.match(/\. ([IV]+)\./)?.[1])).toEqual(parts)
  }
  for (const n of [227, 228]) expect(cycles.some((c) => c.editions.includes(n))).toBe(false)
})

it('uses a distinct illustration for every collection', () => {
  expect(new Set(cycles.map((cycle) => cycle.cover)).size).toBe(cycles.length)
  expect(cycles.every((c) => assets.some((a) => a.id === c.cover && a.kind === 'cover'))).toBe(true)
})

it('serves every seeded cover and arbitrary uploaded covers by exact asset ID', () => {
  const covers = assets.filter((a) => a.kind === 'cover').map((a) => a.id)
  expect(covers).toHaveLength(36)
  for (const n of [...covers, 1307]) {
    const markup = renderToStaticMarkup(createElement(Cover, { n }))
    expect(markup).toContain('<img')
    expect(markup).toContain('class="art"')
    expect(markup).toContain('src="/media/images/' + n + '/small"')
  }
})

it('keeps distinct arrangements of one work in the editorial order, without repeating a fallback', () => {
  const base = { id: '924a927e-ac6c-4001-95c9-bc20ed571461' } as Score
  const alternate = {
    id: '925a927e-ac6c-4001-95c9-bc20ed571461',
    arrangements: [{ id: base.id, original: true }],
  } as Score
  const cycle = { ...cycles[0], editions: [alternate.id, base.id] }
  expect(inProgramOrder(cycle, [base, alternate])?.items).toEqual([alternate, base])
  expect(inProgramOrder(cycle, [{ ...base, id: 'unrelated' }, alternate])).toBeUndefined()
})
