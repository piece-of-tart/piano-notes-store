// Optional live audit of a freshly seeded store. Read public metadata only.
// Run from web with PIANO_TEST_URL set. The regular unit suite stays offline.
import { strict as assert } from 'node:assert'
import { test } from 'vitest'
import type { Schema, Score } from './src/shared'
import { presets, keyCode } from './src/instrument/keyboard'
import { pairOptions } from './src/recital/pair'
import { demoId } from './src/collections'
import paid from '../internal/media/scores/catalog.json'
import classics from '../internal/media/classical/catalog.json'
import arrangements from '../internal/media/arrangements/catalog.json'

const origin = process.env.PIANO_TEST_URL
async function catalog(params: Record<string, string>) {
  const scores: Score[] = []
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ limit: '100', page: String(page), ...params })
    const response = await fetch(origin + '/api/scores?' + query)
    assert.equal(response.status, 200)
    const { items, total }: Schema['Catalog'] = await response.json()
    assert.equal(items.length, Math.min(100, total - scores.length), response.url)
    scores.push(...items)
    if (scores.length === total) return scores
  }
}

test.runIf(origin)(
  'recital pairs fit the slot and the instrument on every seeded edition',
  async () => {
    const all = (await Promise.all(['1', '2', '3'].map((level) => catalog({ level })))).flat()
    const ids = (scores: Score[]) => scores.map((s) => s.id).sort()
    const seed = [...paid.map((_, i) => i + 1), ...[...classics, ...arrangements].map((s) => s.number)]
    assert.deepEqual(ids(all), seed.map(demoId).sort())
    assert.equal(new Set(ids(all)).size, all.length)
    const pauses = [0, 15000, 30000, 60000]
    const slots = Array.from({ length: 15 }, (_, i) => (i + 1) * 60000)
    let checked = 0
    let choices = 0
    for (const keys of presets) {
      const fits = (s: Score) => s.keyboard && s.keyboard.low >= keys.low && s.keyboard.high <= keys.high
      const usable = all.filter((s) => fits(s) && !s.excerpt && s.price === 0)
      for (const level of [1, 2, 3]) {
        const group = usable.filter((s) => s.level === level)
        for (const seconds of [69, 119, 900]) {
          const live = await catalog({
            level: String(level),
            keys: keyCode(keys),
            maxPrice: '0',
            complete: 'true',
            maxDuration: String(seconds),
          })
          assert.deepEqual(ids(live), ids(group.filter((s) => s.durationMs <= seconds * 1000)))
        }
        for (const first of all.filter((s) => s.level === level)) {
          for (const pause of pauses) {
            for (const limit of slots) {
              const remaining = limit - first.durationMs - pause
              const seconds = Math.ceil(remaining / 1000)
              const options = pairOptions(first, all, limit, keys, pause)
              const fromShortlist =
                seconds < 1
                  ? []
                  : pairOptions(
                      first,
                      group.filter((s) => s.durationMs <= seconds * 1000),
                      limit,
                      keys,
                      pause,
                    )
              assert.deepEqual(
                fromShortlist.map((s) => s.score.id),
                options.map((s) => s.score.id),
              )
              assert.ok(options.length <= 2)
              if (first.excerpt || !fits(first)) assert.equal(options.length, 0)
              for (const { score, reason } of options) {
                assert.ok(fits(score) && score.owned && !score.excerpt && score.price === 0)
                assert.equal(score.level, first.level)
                assert.ok(reason && score.durationMs <= remaining)
                assert.notEqual(first.workId, score.workId)
                assert.notEqual(first.id, score.id)
                assert.ok(!first.arrangements?.some((a) => a.id === score.id))
                choices++
              }
              checked++
            }
          }
        }
      }
    }
    assert.equal(checked, seed.length * presets.length * pauses.length * slots.length)
    const handel = all.find((s) => s.id === demoId(29))!
    const chopin = pairOptions(handel, all, 180000, presets[0]).find((s) => s.score.id === demoId(128))
    assert.ok(chopin)
    assert.equal(handel.durationMs + 15000 + chopin.score.durationMs, 179221)
    console.log('Проверено сочетаний', checked, 'вариантов второй пьесы', choices)
  },
  60000,
)
