import { expect, it } from 'vitest'
import { duetCues } from '../player/practice'
import { beatAt, phraseLayout, phrases } from './phrases'

it('matches every playable phrase to four printed bars and absolute cue times', () => {
  expect([...phrases.keys()].sort()).toEqual([...duetCues.keys()].sort())
  for (const [id, plans] of phrases) {
    expect(plans.map((p) => p.cue)).toEqual(duetCues.get(id))
    const [opening, answer, bridge] = plans
    expect(plans.map((p) => p.cue.first)).toEqual([1, 5, 3])
    expect(bridge.cue.start).toBe(opening.cue.beats[6])
    expect(bridge.cue.beats[6]).toBe(answer.cue.start)
    expect(bridge.cue.end).toBe(answer.cue.beats[6])
    expect(bridge.bars.map(({ left, width }) => [left, width])).toEqual(
      [...opening.bars.slice(2), ...answer.bars.slice(0, 2)].map(({ left, width }) => [left, width]),
    )
    for (const phrase of plans) {
      const { cue } = phrase
      expect(cue.beats).toHaveLength(12)
      expect(beatAt(cue.start, cue)).toBe(0)
      expect(beatAt(cue.end - 1, cue)).toBe(11)
      for (let i = 1; i < cue.beats.length; i++) {
        expect(beatAt(cue.beats[i] - 1, cue)).toBe(i - 1)
        expect(beatAt(cue.beats[i], cue)).toBe(i)
      }
      for (const wrapped of [true, false]) {
        const { source, bars, high, width, height, nextRow } = phraseLayout(phrase, wrapped)
        expect(source.left).toBeGreaterThanOrEqual(0)
        expect(source.left + source.width).toBeLessThanOrEqual(1000)
        expect(source.top).toBeGreaterThanOrEqual(0)
        expect(source.top + source.height).toBeLessThanOrEqual(1414)
        expect(bars).toHaveLength(4)
        bars.forEach((box, i) => {
          expect(box.width).toBeGreaterThan(0)
          expect(box.left + box.width).toBeLessThanOrEqual(width)
          expect(box.top + high).toBeLessThanOrEqual(height)
          expect(box.top).toBe(wrapped && i >= 2 ? nextRow : 0)
          const previous = bars[i - 1]
          expect(box.left).toBe(
            previous?.top === box.top ? previous.left + previous.width : phrase.lead.width,
          )
        })
      }
    }
  }
})
