// Read-only acceptance check for the seeded storefront. Build the reference
// from individual difficulty levels, without asking the server for facets.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { load } from 'js-yaml'
import { demoLibrary } from './verify-search.mjs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const tonalityIndex = JSON.parse(read('seed/tonalities.json'))
const composers = JSON.parse(read('seed/editorial.json'))
  .filter((item) => item.kind === 'composer')
  .map((item) => ({ key: item.slug, name: item.title, editions: item.body.editions }))
const genres = load(read('contracts/openapi.yaml')).components.schemas.Genre.enum
const url = process.env.PIANO_TEST_URL ?? 'http://127.0.0.1:8080'
const ids = (scores) => scores.map((s) => s.id)

async function catalog(params, limit, counts, toneCounts) {
  const items = []
  let total
  for (let page = 1; total === undefined || items.length < total; page++) {
    const query = new URLSearchParams({ ...params, limit, page })
    if (toneCounts) query.set('tonalityFacets', 'true')
    if (counts) query.set('facets', 'true')
    const res = await fetch(url + '/api/scores?' + query)
    assert.ok(res.ok, res.status + ' ' + res.url)
    const data = await res.json()
    total ??= data.total
    assert.equal(data.total, total, res.url)
    assert.equal(data.items.length, Math.min(limit, total - items.length), res.url)
    assert.deepEqual(data.genreCounts, counts, res.url)
    assert.deepEqual(data.tonalityCounts, toneCounts, res.url)
    items.push(...data.items)
  }
  assert.equal(new Set(ids(items)).size, total, 'Repeated edition ' + new URLSearchParams(params))
  return items
}

// demoLibrary checks the public family links against the local edition numbers.
const { all, editions } = await demoLibrary()
const numbers = new Map(editions.map((s) => [s.number, s.id]))
const roots = new Map(editions.map((s) => [s.id, numbers.get(s.base ?? s.number)]))
const scores = []
for (const level of [1, 2, 3]) {
  for (const score of await catalog({ level }, 50)) {
    assert.equal(score.level, level, score.id)
    assert.equal(score.state, 'published', score.id)
    assert.ok(
      score.genres.every((tag) => genres.includes(tag)),
      score.id,
    )
    scores.push(score)
  }
}
assert.deepEqual(ids(scores).sort(), ids(editions).sort())
assert.equal(Object.keys(tonalityIndex).length, scores.length)
const tonality = new Map(editions.map((s) => [s.id, tonalityIndex[s.number]]))
for (const s of scores) {
  assert.match(s.tonality, /^[A-G][#b]?m?$/)
  assert.equal(s.tonality, tonality.get(s.id), s.id)
  for (const a of s.arrangements ?? []) assert.equal(a.tonality, tonality.get(a.id), a.id)
}
const allKeys = [...new Set(tonality.values())]
const sameKey = (s, choice) => {
  const name = tonality.get(s.id)
  return !choice || choice === name || choice === (name.endsWith('m') ? 'minor' : 'major')
}
assert.deepEqual(
  ids(scores.filter((s) => s.excerpt)).sort(),
  [101, 102, 104, 105].map((n) => numbers.get(n)),
)
// Only the seeded gallery has this artwork allocation. A seller can
// deliberately reuse a print or replace it when publishing a new edition.
const covers = new Map(all.map((s) => [s.id, s.cover]))
function distinctPrints(ids, name) {
  const prints = ids.map((id) => covers.get(id))
  assert.ok(
    prints.every((n) => n >= 1 && n <= 36),
    name,
  )
  assert.equal(new Set(prints).size, ids.length, name)
}
for (let offset = 0; offset < all.length; offset += 12)
  distinctPrints(ids(all.slice(offset, offset + 12)), 'gallery page ' + (1 + offset / 12))
assert.ok(genres.length >= 14)
assert.deepEqual(new Set(scores.flatMap((s) => s.genres)), new Set(genres))

// Cross-check the editorial index against credits, including both composers
// of Sun Flower Slow Drag. Anonymous pieces have no composer profile.
const authors = new Map()
for (const { key, name, editions } of composers) {
  const credits = scores.filter((s) => s.composer.split(' и ').includes(name))
  assert.ok(credits.length && !authors.has(key), key)
  assert.deepEqual(editions.map((n) => numbers.get(n)).sort(), ids(credits).sort(), key)
  authors.set(key, new Set(ids(credits)))
}
assert.ok(authors.size >= 28)
const named = scores.filter((s) => s.composer !== 'Неизвестный автор')
assert.deepEqual(
  new Set(named.flatMap((s) => s.composer.split(' и '))),
  new Set(composers.map((c) => c.name)),
)

// Make a single pass in editorial preference order. The original wins if it
// passes every filter, otherwise use the first eligible level in this family.
const alternative = (s) => Number(roots.get(s.id) !== s.id)
scores.sort((a, b) => alternative(a) - alternative(b) || a.level - b.level || a.id.localeCompare(b.id))
function reference(params) {
  const { genre, withGenre, composer, level, arranged, maxPages, maxDuration, maxPrice, complete } = params
  const selection = params.ids?.split(',')
  const [low, high] = params.keys?.split('-').map(Number) ?? []
  const key = (s) => (selection ? s.id : roots.get(s.id))
  const candidates = scores.filter(
    (s) =>
      (!selection || selection.includes(s.id)) &&
      (!composer || authors.get(composer).has(s.id)) &&
      (!genre || s.genres.includes(genre)) &&
      (!level || s.level === level) &&
      (!arranged || s.arrangements?.length > 1) &&
      (!maxPages || s.pages <= maxPages) &&
      (!maxDuration || s.durationMs <= maxDuration * 1000) &&
      (maxPrice === undefined || s.price <= maxPrice) &&
      (!complete || !s.excerpt) &&
      (!params.keys || (s.keyboard && s.keyboard.low >= low && s.keyboard.high <= high)),
  )
  const tones = {}
  const tagged = candidates.filter((s) => !withGenre || s.genres.includes(withGenre))
  for (const name of [...allKeys, 'major', 'minor']) {
    const n = new Set(tagged.filter((s) => sameKey(s, name)).map(key)).size
    if (n) tones[name] = n
  }
  const inKey = candidates.filter((s) => sameKey(s, params.tonality))
  const counts = {}
  for (const tag of genres) {
    const count = new Set(inKey.filter((s) => s.genres.includes(tag)).map(key)).size
    if (count) counts[tag] = count
  }
  const works = new Map()
  for (const s of inKey) {
    if (withGenre && !s.genres.includes(withGenre)) continue
    if (!works.has(key(s))) works.set(key(s), s)
  }
  const order = selection
    ? (a, b) => selection.indexOf(a.id) - selection.indexOf(b.id)
    : (a, b) => a.price - b.price || a.id.localeCompare(b.id)
  return { counts, tones, expected: ids([...works.values()].sort(order)) }
}

// An example has to lead to the same edition a visitor would find by
// applying the mood, even if the current page or second tag has no matches.
const moods = ['calm', 'lyrical', 'bright', 'energetic', 'dramatic', 'horror']
const byId = new Map(scores.map((s) => [s.id, s]))
const accessRank = (s) => (s.owned ? 0 : 2) + Number(!!s.excerpt)
let selections = 0
let examples = 0
async function checkExamples(params, counts) {
  const request = new URLSearchParams({ ...params, limit: 1, page: 2, facets: true, moodExamples: true })
  const res = await fetch(url + '/api/scores?' + request, { headers: { 'X-Piano-Account': 'guest' } })
  assert.ok(res.ok, res.status + ' ' + res.url)
  const data = await res.json()
  assert.deepEqual(data.genreCounts, counts, res.url)
  const matched = moods.filter((tag) => counts[tag])
  assert.deepEqual(Object.keys(data.moodExamples).sort(), matched.sort(), res.url)
  selections++
  for (const tag of matched) {
    const score = data.moodExamples[tag]
    const { expected } = reference({ ...params, withGenre: tag })
    assert.equal(expected.length, counts[tag], res.url)
    assert.ok(expected.includes(score.id), tag + ' ' + res.url)
    assert.deepEqual(score, byId.get(score.id), res.url)
    assert.equal(accessRank(score), Math.min(...expected.map((id) => accessRank(byId.get(id)))), res.url)
    examples++
  }
}

async function check(params, limits = [100, 5]) {
  const { counts, tones, expected } = reference(params)
  const query = { ...params, sort: params.ids ? 'selection' : 'asc' }
  await checkExamples(query, counts)
  for (const limit of limits) {
    const result = await catalog(query, limit, counts, tones)
    assert.deepEqual(ids(result), expected, new URLSearchParams(query).toString())
  }
  return expected
}

await check({})
for (const [composer, editions] of authors) {
  distinctPrints(await check({ composer }), composer)
  const exact = [...editions].reverse()
  for (let offset = 0; offset < exact.length; offset += 100) {
    await check({ composer, ids: exact.slice(offset, offset + 100).join(',') }, [5])
  }
}

const short = { maxPrice: 0, maxDuration: 60, maxPages: 1, complete: true }
const shortScores = await check(short)
const compactScores = await check({ ...short, keys: '36-84' })
assert.ok(compactScores.length > 0 && compactScores.length < shortScores.length)
// One of the Schumann originals already fits a small instrument. The
// other work should automatically fall back to its complete teaching score.
const scenes = { composer: 'schumann', arranged: true, complete: true, maxPrice: 0 }
const sceneIDs = (...ns) => ns.map((n) => numbers.get(n))
assert.deepEqual(await check(scenes, [1, 100]), sceneIDs(19, 34))
assert.deepEqual(await check({ ...scenes, level: 1 }, [1, 100]), sceneIDs(129, 130))
assert.deepEqual(await check({ ...scenes, keys: '36-84' }), sceneIDs(34, 129))
assert.deepEqual(await check({ ...scenes, level: 1, ...short }), sceneIDs(130))
const restrictions = [
  short,
  { keys: '36-96', maxPrice: 0 },
  { level: 2, maxDuration: 180, maxPages: 3 },
  { keys: '28-103', maxPrice: 20000, complete: true },
]
let pairs = 0
for (const genre of genres) {
  await check({ genre })
  for (const withGenre of genres) {
    if (withGenre === genre) continue
    // Swapping the two tags keeps the results but changes the facet baseline.
    await check({ genre, withGenre })
    await check({ genre, withGenre, ...restrictions[pairs % restrictions.length] }, [5])
    pairs++
  }
}

// B1–C♯6 excludes the original Grieg but fits both teaching editions. Counting
// the same family twice, or picking a winner before filtering, changes the result.
const grieg = { composer: 'grieg', arranged: true, genre: 'horror', withGenre: 'energetic', keys: '35-85' }
const [excerpt, full, original] = [102, 103, 18].map((n) => numbers.get(n))
assert.deepEqual(await check(grieg), [excerpt])
assert.deepEqual(await check({ ...grieg, complete: true }), [full])
const selected = [full, original, excerpt, full].join(',')
assert.deepEqual(await check({ ...grieg, ids: selected }, [1, 100]), [full, excerpt])
assert.deepEqual(await check({ ...grieg, tonality: 'Am' }), [excerpt])
assert.deepEqual(await check({ ...grieg, tonality: 'Bm' }), [full])
assert.deepEqual(await check({ ...grieg, ids: selected, tonality: 'Bm' }, [1, 100]), [full])
await check({ tonality: 'minor' })
await check({ tonality: 'major' })
for (const key of allKeys) {
  await check({ tonality: key }, [1, 50])
  await check({ ...short, tonality: key }, [2, 100])
}
console.log('Проверено тональностей ' + allKeys.length)
console.log('Проверено авторов ' + authors.size + ', пар тегов ' + pairs + ', изданий ' + scores.length)
console.log('Подборов по настроению ' + selections + ', примеров ' + examples)
