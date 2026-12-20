import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { demoId } from './collections'
import { cycles } from './cycles'
import { guideData } from './app/content'
const czerny = guideData.czerny
import { supportsHands, validSegment } from './player/practice'
import { ScoreGuide } from './ScoreGuide'

const scores = new URL('../../seed/editions/scores/', import.meta.url)
const versions = new URL('../../seed/editions/arrangements/', import.meta.url)
const classics = new URL('../../seed/editions/classical/', import.meta.url)
const guidedClassics = (
  JSON.parse(readFileSync(new URL('catalog.json', classics), 'utf8')) as {
    number: number
    title: string
  }[]
).filter((s) =>
  [16, 19, 34, 106, 107, 108, 123, 124, 125, 126, 127, ...czerny.map((e) => e.number)].includes(s.number),
)
const adaptations: { number: number; title: string }[] = JSON.parse(
  readFileSync(new URL('catalog.json', versions), 'utf8'),
)
const catalog: { title: string }[] = JSON.parse(readFileSync(new URL('catalog.json', scores), 'utf8'))

it('matches the opening time signature and tempo of every bundled demo MIDI', () => {
  expect(catalog).toHaveLength(12)
  const tips = new Set<string>()
  expect(adaptations).toHaveLength(8)
  expect(guidedClassics).toHaveLength(11 + czerny.length)
  const editions = [
    ...catalog.map(({ title }, i) => ({ number: i + 1, title, dir: scores })),
    ...adaptations.map((s) => ({ ...s, dir: versions })),
    ...guidedClassics.map((s) => ({ ...s, dir: classics })),
  ]
  for (const { number, title, dir } of editions) {
    const id = demoId(number)
    const html = renderToStaticMarkup(<ScoreGuide s={{ id, title }} />)
    const midi = readFileSync(new URL(String(number).padStart(2, '0') + '.mid', dir))
    // Both events occur at tick zero in the first track in these files.
    const meter = midi.indexOf(Buffer.from([0, 0xff, 0x58, 4]))
    const tempo = midi.indexOf(Buffer.from([0, 0xff, 0x51, 3]))
    expect(meter).toBeGreaterThan(0)
    expect(tempo).toBeGreaterThan(0)
    expect(html).toContain(`${midi[meter + 4]}/${2 ** midi[meter + 5]}`)
    expect(html).toContain(`${Math.round(60_000_000 / midi.readUIntBE(tempo + 4, 3))} уд/мин`)
    const tip = html.match(/<p>(.+?)<\/p>/)?.[1] ?? ''
    expect(tip.length).toBeGreaterThan(0)
    tips.add(tip)
  }
  expect(tips.size).toBe(editions.length)
})

it('provides two distinct practice loops and separate hands for each new exercise in Op. 821', () => {
  const cycle = cycles.find((c) => c.key === 'czerny-821')!
  expect(cycle.editions).toEqual([127, ...czerny.map((e) => e.number)])
  const tips = new Set<string>()
  for (const study of czerny) {
    expect(supportsHands(demoId(study.number))).toBe(true)
    expect(study.steps).toHaveLength(2)
    expect(study.steps[0].start).toBe(0)
    expect(study.steps[0].end).toBeLessThan(study.steps[1].start)
    for (const step of study.steps) {
      expect(validSegment(step, study.durationMs)).toBe(true)
      tips.add(step.tip)
    }
  }
  expect(tips.size).toBe(2 * czerny.length)
})

it('does not attach demo guidance to another edition with the same title', () => {
  const id = '20000000-0000-4000-8000-000000000001'
  expect(renderToStaticMarkup(<ScoreGuide s={{ id, title: catalog[0].title }} />)).toBe('')
})
