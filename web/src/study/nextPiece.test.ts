import { describe, expect, it } from 'vitest'
import { demoId } from '../collections'
import { presets } from '../instrument/keyboard'
import type { Score } from '../shared'
import { nextPieces } from './nextPiece'

const keys = presets[0] // C2–C6
function piece(id: string, changes: Partial<Score> = {}): Score {
  return {
    id,
    workId: 'work-' + id,
    title: id,
    composer: 'Автор',
    arranger: '',
    genres: ['study', 'bright', 'classical'],
    level: 1,
    price: 0,
    owned: true,
    state: 'published',
    cover: 1,
    pages: 1,
    durationMs: 60000,
    previewMs: 15000,
    keyboard: keys,
    reason: '',
    history: [],
    ...changes,
  }
}

function versions(...ids: string[]) {
  return ids.map((id, i) => ({ ...piece(id), original: i === 0 }))
}

describe('Что сыграть дальше', () => {
  const source = piece('current')
  it('requires the same level, full free access and both keyboard endpoints', () => {
    const items = [
      piece('lower', { keyboard: { low: 35, high: 83 } }),
      piece('higher', { keyboard: { low: 37, high: 85 } }),
      piece('unknown', { keyboard: undefined }),
      piece('purchased', { price: 100 }),
      piece('locked', { owned: false }),
      piece('unlisted', { state: 'unlisted' }),
      piece('harder', { level: 2 }),
      piece('excerpt', { arranger: 'Нина Примерова', excerpt: true }),
      piece('fits'),
    ]
    expect(nextPieces(source, items, [], keys).map((p) => p.score.id)).toEqual(['fits'])
    expect(nextPieces(source, items, [], { low: 50, high: 78 })).toEqual([])
  })

  it('uses the edition flag even when the arranger credit is empty or resembles a label', () => {
    const full = piece('full', { arranger: 'Учебный фрагмент · Название студии' })
    const excerpt = piece('excerpt', { excerpt: true })
    expect(nextPieces(source, [excerpt, full], [], keys).map((p) => p.score)).toEqual([full])
  })

  it('excludes the source family, played and active versions, and groups duplicates', () => {
    const current = piece('active', { arrangements: versions('base', 'active') })
    const arrangements = versions('new', 'alternative')
    const items = [
      current,
      piece('base'),
      piece('original', { arrangements: versions('original', 'finished') }),
      piece('saved'),
      piece('alternative', { arrangements, durationMs: 90000 }),
      piece('new', { arrangements }),
      piece('new'),
    ]
    const matches = nextPieces(current, items, ['finished', 'saved'], keys)
    expect(matches.map((p) => p.score.id)).toEqual(['new'])
  })

  it('prefers the exact next menuet even over a closer mood, never skips a missing edition', () => {
    const start = piece(demoId(108), { genres: ['dance', 'bright', 'calm'] })
    const follow = piece(demoId(106), { genres: ['dance', 'bright'], durationMs: 41143 })
    const last = piece(demoId(107), { genres: ['dance', 'lyrical', 'calm'] })
    const similar = piece('other', { genres: start.genres })
    const items = [last, similar, follow]
    expect(nextPieces(start, items, [], keys)[0]).toEqual({
      score: follow,
      reason: 'Следом в программе «Первые менуэты»',
    })
    expect(nextPieces(follow, [similar, last], [], keys)[0].score).toBe(last)
    const rest = nextPieces(start, items, [follow.id], keys)
    expect(rest.map((p) => p.score.id)).toEqual(['other', last.id])
    expect(rest.every((p) => !p.reason.includes('программе'))).toBe(true)
    const alternate = piece('easier', { arrangements: versions(follow.id, 'easier') })
    expect(nextPieces(start, [alternate], [], keys)[0].reason).not.toContain('программе')
  })

  it('uses the specific prelude/fugue pair rather than the whole Bach selection', () => {
    const prelude = piece(demoId(86), { level: 3, genres: ['prelude'] })
    const fugue = piece(demoId(74), { level: 3, genres: ['dramatic'], durationMs: 246428 })
    expect(nextPieces(prelude, [fugue], [], keys)[0].reason).toContain('Прелюдия и фуга')
    expect(nextPieces(prelude, [{ ...fugue, level: 2 }], [], keys)).toEqual([])
  })

  it('ranks form and duration, caps results at three and resolves ties consistently', () => {
    const items = [
      piece('mood', { genres: ['bright'] }),
      piece('b', { genres: ['study'] }),
      piece('long', { genres: ['study'], durationMs: 90000 }),
      piece('a', { genres: ['study'] }),
    ]
    const choices = nextPieces(source, items, [], keys)
    expect(choices.map((p) => p.score.id)).toEqual(['a', 'b', 'long'])
    expect(choices.every((p) => p.reason === 'Ещё один этюд')).toBe(true)
    expect(nextPieces(source, items.reverse(), [], keys)).toEqual(choices)
  })

  it('uses duration only as a fallback and never treats classical as a shared cue', () => {
    const items = [
      piece('long', { genres: ['classical'], durationMs: 78001 }),
      piece('short', { genres: [], durationMs: 42000 }),
      piece('border', { genres: ['classical'], durationMs: 78000 }),
      piece('close', { genres: [] }),
      piece('mood', { genres: ['bright'], durationMs: 100000 }),
    ]
    const choices = nextPieces(source, items, [], keys)
    expect(choices.map((p) => p.score.id)).toEqual(['mood', 'close', 'border'])
    expect(choices[1].reason).toBe('Близкая длительность')
    expect(nextPieces(source, items.slice(0, 2), [], keys)).toEqual([])
  })
})
