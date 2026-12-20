// Read-only audit of a seeded catalog. PIANO_BEFORE_DIR may point to a
// snapshot of the previous full and preview streams, e.g. 13-full.json.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { layers, recording, samplePath } from './src/player/keys.ts'
import { parseTrack } from './src/player/track.ts'
import { demoLibrary } from './verify-search.mjs'
import catalog from '../seed/editions/classical/catalog.json' with { type: 'json' }
import guides from '../seed/guides.json' with { type: 'json' }
const studies = guides.czerny

const baseURL = process.env.PIANO_TEST_URL ?? 'http://127.0.0.1:8080'
const before = process.env.PIANO_BEFORE_DIR
// The comparison snapshot predates the new exercises. Continue auditing all
// published recordings even when that snapshot has no corresponding file.
const lastInSnapshot = 127
// Independent edition numbers for the formerly constant performances.
const voiced = new Set([
  13, 14, 15, 20, 21, 22, 23, 24, 25, 29, 31, 32, 36, 37, 38, 39, 41, 42, 44, 46, 48, 50, 51, 54, 56, 57, 58,
  59, 60, 62, 63, 64, 65, 68, 70, 72, 73, 74, 76, 77, 78, 81, 82, 84, 86, 87, 90, 91, 93, 94, 96, 109, 110,
  111, 112, 113, 114, 116, 117, 118, 134, 136, 138, 140, 141, 143, 145, 146, 149, 150, 151, 152, 153, 154,
  155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175,
  176, 177, 178, 179, 180, 181, 182, 187, 188, 189, 190, 191, 192, 200, 201, 202, 203, 204, 205, 206, 208,
  209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222, 223, 224, 225, 227, 228, 229, 230,
  231, 232, 233, 234, 235, 236, 237,
])

// Use the player's selection at a fixed key to count layers independently
// of pitch. Count note attacks only once, on the full performance.
const layerFor = new Map(layers.map((layer) => [samplePath(60, layer), layer]))
const layer = (velocity) => layerFor.get(recording(60, velocity).path)
const layerCounts = new Map(layers.map((n) => [n, 0]))
const perEdition = []
const velocities = []
let attacks = 0
let snapshotAttacks = 0
let snapshotVoiced = 0
let changed = 0
let oldLoudest = 0
let newLoudest = 0

function compare(number, part, track) {
  const file = join(before, number + '-' + part + '.json')
  const original = JSON.parse(readFileSync(file, 'utf8'))
  const old = parseTrack(original)
  if (part === 'full') {
    const levels = new Set(old.notes.map((note) => note.velocity))
    assert.equal(levels.size === 1, voiced.has(number), file)
    oldLoudest += old.notes.filter((note) => layer(note.velocity) === layers.at(-1)).length
  }
  // Allow only noteOn velocity edits in the target editions, preserving
  // the exact event order, time, keys, channels, releases and controller data.
  if (voiced.has(number)) {
    assert.equal(track.events.length, original.events.length, file)
    let edits = 0
    for (const [i, event] of original.events.entries()) {
      if (event.type !== 'noteOn' || event.velocity === track.events[i].velocity) continue
      event.velocity = track.events[i].velocity
      edits++
    }
    assert.ok(edits > 0, 'Unchanged dynamics in ' + file)
    if (part === 'full') changed += edits
  }
  assert.deepEqual(track, original, file)
}

async function load({ id, number }, part) {
  const response = await fetch(baseURL + '/api/media/' + id + '/' + part + '.json')
  assert.ok(response.ok, response.status + ' ' + response.url)
  const track = await response.json()
  const { notes } = parseTrack(track)
  assert.equal(notes.length, track.events.filter((e) => e.type === 'noteOn').length, response.url)
  if (before && number <= lastInSnapshot) compare(number, part, track)
  return { ...track, notes }
}

const { editions } = await demoLibrary()
const classics = editions.filter((e) => e.price === 0 && !e.base)
assert.equal(classics.length, catalog.length)
for (const edition of classics) {
  const { number } = edition
  const [full, preview] = await Promise.all([load(edition, 'full'), load(edition, 'preview')])
  assert.equal(full.durationMs, edition.durationMs, 'Duration of ' + number)
  if (number === 154) {
    const unison = full.notes.filter((n) => n.start === 5769 && n.key === 57)
    assert.deepEqual(
      unison.map((n) => n.channel),
      [0],
      'Handel Prelude, bar 3',
    )
  }
  const study = studies.find((s) => s.number === number)
  if (study) {
    assert.equal(full.durationMs, study.durationMs, 'Practice duration of ' + number)
    for (const { start, end, bars } of study.steps) {
      const label = number + ' bars ' + bars
      const passage = full.notes.filter((n) => n.start >= start && n.start < end)
      assert.equal(passage[0]?.start, start, label)
      assert.ok(
        full.notes.some((n) => n.start === end),
        label,
      )
      assert.deepEqual(new Set(passage.map((n) => n.channel)), new Set([0, 1]), label)
    }
  }
  assert.equal(preview.durationMs, Math.min(30000, Math.floor(full.durationMs / 4)), 'Preview of ' + number)
  const prefix = full.events.filter((e) => e.atMs < preview.durationMs)
  assert.deepEqual(preview.events.slice(0, prefix.length), prefix, 'Preview prefix of ' + number)
  for (const e of preview.events.slice(prefix.length)) {
    assert.equal(e.atMs, preview.durationMs, 'Unexpected event at end of preview ' + number)
    assert.ok(e.type === 'noteOff' || (e.type === 'sustain' && e.value === 0), 'Open note in ' + number)
  }

  const levels = full.notes.map((note) => note.velocity)
  const unique = new Set(levels)
  assert.ok(unique.size > 1, 'Constant velocity in ' + number)
  attacks += levels.length
  if (number <= lastInSnapshot) {
    snapshotAttacks += levels.length
    if (voiced.has(number)) snapshotVoiced += levels.length
  }
  for (const v of levels) {
    const n = layer(v)
    assert.ok(layerCounts.has(n), 'Unknown Salamander layer in ' + number)
    layerCounts.set(n, layerCounts.get(n) + 1)
    if (number <= lastInSnapshot && n === layers.at(-1)) newLoudest++
  }
  if (!voiced.has(number)) continue
  const count = new Set(levels.map(layer)).size
  assert.ok(unique.size >= 15 && count >= 3, 'Insufficient dynamics in ' + number)
  assert.ok(
    levels.every((v) => v >= 25 && v <= 99),
    'Unexpected velocity in ' + number,
  )
  perEdition.push(count)
  velocities.push(...levels)
}
assert.equal(perEdition.length, voiced.size)
assert.equal(snapshotVoiced, 75962)
assert.equal(snapshotAttacks, 120183)
velocities.sort((a, b) => a - b)
const percentile = (p) => velocities[Math.floor((velocities.length - 1) * p)]
console.log('Проверено полных записей и превью ' + classics.length + ', нажатий ' + attacks)
console.log('Слои Salamander по числу нажатий', Object.fromEntries(layerCounts))
console.log('Обновлено изданий ' + perEdition.length + ', нажатий в них ' + velocities.length)
console.log('Слоёв на издание от ' + Math.min(...perEdition) + ' до ' + Math.max(...perEdition))
console.log('Сила нажатия в обновлённых изданиях, P10 / P50 / P90', [0.1, 0.5, 0.9].map(percentile))
if (before) {
  const unchanged = classics.filter((s) => s.number <= lastInSnapshot && !voiced.has(s.number))
  console.log(
    'В исходном наборе изменена только сила ' + changed + ' нажатий. Без изменений ' + unchanged.length,
  )
  console.log('Самый громкий слой исходного набора до и после', oldLoudest, newLoudest)
}
