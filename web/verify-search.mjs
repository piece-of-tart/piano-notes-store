// Optional exhaustive check against a local seeded catalog. Only reads public
// metadata. Precise result sets and negative controls live in tests/api.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const json = (file) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'))
// Only the original twelve use positional numbering, as in media.Demos().
const paid = json('seed/editions/scores/catalog.json').map((s, i) => ({ number: i + 1, ...s }))
const classics = json('seed/editions/classical/catalog.json')
const arrangements = json('seed/editions/arrangements/catalog.json')
const url = process.env.PIANO_TEST_URL ?? 'http://127.0.0.1:8080'
const id = (n) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')

async function catalog(params = {}) {
  const items = []
  const limit = 50 // Exercise pagination on the original seed, too.
  let total
  for (let page = 1; total === undefined || items.length < total; page++) {
    const res = await fetch(url + '/api/scores?' + new URLSearchParams({ ...params, limit, page }))
    assert.ok(res.ok, res.status + ' ' + res.url)
    const data = await res.json()
    total ??= data.total
    assert.equal(data.total, total, res.url)
    assert.equal(data.items.length, Math.min(limit, total - items.length), res.url)
    items.push(...data.items)
  }
  assert.equal(new Set(items.map((s) => s.id)).size, total, 'Repeated edition across pages')
  return items
}

// Both checks require an exact match to the local seed. Count each work once
// in the gallery and every edition once in the comparison / reading checks.
export async function demoLibrary() {
  assert.equal(paid.length, 12)
  const parents = new Map(arrangements.map((s) => [s.number, s.base]))
  for (const [n, base] of [
    [101, 13],
    [102, 18],
    [103, 18],
    [104, 22],
    [105, 22],
    [128, 16],
    [129, 19],
    [130, 34],
  ]) {
    assert.equal(parents.get(n), base, 'Wrong parent for teaching edition ' + n)
  }
  const roots = [...paid, ...classics]
  const sources = [...roots, ...arrangements]
  const byID = new Map()
  for (const source of sources) {
    assert.ok(Number.isSafeInteger(source.number) && source.number > 0, source.title)
    const key = id(source.number)
    assert.ok(!byID.has(key), 'Repeated number ' + source.number)
    byID.set(key, source)
  }
  for (let n = 1; n <= 105; n++) assert.ok(byID.has(id(n)), 'Missing initial edition ' + n)

  const all = await catalog()
  assert.deepEqual(all.map((s) => s.id).sort(), roots.map((s) => id(s.number)).sort())
  const editions = []
  for (const root of all) {
    for (const edition of root.arrangements ?? [root]) {
      const source = byID.get(edition.id)
      assert.ok(source, edition.id)
      assert.equal(Boolean(edition.excerpt), Boolean(source.excerpt), edition.id)
      assert.equal(id(source.base ?? source.number), root.id, edition.id)
      if (root.arrangements) assert.equal(edition.original, !source.base, edition.id)
      assert.equal(root.title, source.title, edition.id)
      assert.equal(root.composer, source.composer, edition.id)
      if (source.level) assert.equal(edition.level, source.level, edition.id)
      if (source.number <= 12) assert.ok(edition.price > 0, edition.id)
      else assert.equal(edition.price, 0, edition.id)
      assert.ok(edition.pages > 0, edition.id)
      editions.push({ ...edition, number: source.number, base: source.base })
    }
  }
  assert.deepEqual(editions.map((s) => s.id).sort(), [...byID.keys()].sort())
  return { all, editions }
}

async function verifySearch() {
  const { all, editions } = await demoLibrary()
  const aliases = json('internal/market/search_aliases.json')
  const expected = new Map()
  const query = (q, n) => {
    if (!expected.has(q)) expected.set(q, new Set())
    expected.get(q).add(id(n))
  }

  assert.equal(Object.keys(aliases).length, classics.length)
  for (const { number, title } of classics) {
    const names = aliases[number]
    assert.ok(names?.length, 'Missing aliases for ' + title)
    query(title, number)
    query(names[0] + ' ' + title, number)
    for (const name of names) query(name, number)
  }
  const missing = []
  for (const [q, ids] of expected) {
    const items = await catalog({ q })
    for (const target of ids) if (!items.some((s) => s.id === target)) missing.push({ q, target })
  }
  assert.deepEqual(missing, [])
  for (const [low, high] of [
    [36, 84],
    [36, 96],
    [28, 103],
    [21, 108],
  ]) {
    const keys = low + '-' + high
    const inside = (s) => s.keyboard.low >= low && s.keyboard.high <= high
    const eligible = all.filter((s) => (s.arrangements ?? [s]).some(inside))
    const result = await catalog({ keys })
    assert.equal(result.length, eligible.length)
    assert.ok(result.every(inside))
    const family = (s) => s.arrangements?.find((a) => a.original)?.id ?? s.id
    assert.deepEqual(result.map(family).sort(), eligible.map(family).sort())
    console.log(keys + ' · произведений ' + result.length + ', изданий ' + editions.filter(inside).length)
  }
  console.log('Проверено поисковых запросов ' + expected.size + ', произведений ' + classics.length)
}

if (fileURLToPath(import.meta.url) === process.argv[1]) await verifySearch()
