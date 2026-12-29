import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PlayButton, usePlayback } from '../Playback'
import { demoId } from '../collections'
import type { Score } from '../shared'
import { Transport } from './transport'
import type { Instrument } from './piano'

const url = (id: number) => '/api/media/' + demoId(id) + '/full.json'
const start = 115833
const end = start + 12000
const clipRange = { start, end }
const attack = (atMs: number, channel = 0) => ({ type: 'noteOn', channel, note: 60, velocity: 50, atMs })
const track = {
  durationMs: end + 1000,
  events: [
    attack(0),
    { type: 'noteOff', channel: 0, note: 60, atMs: start },
    attack(start),
    attack(start, 1),
    attack(end - 40),
    attack(end, 1),
    attack(end + 1),
  ],
}

function instrument() {
  return {
    now: 0,
    resume: vi.fn(async () => {}),
    prepare: vi.fn<NonNullable<Instrument['prepare']>>(),
    strike: vi.fn<Instrument['strike']>(),
    silence: vi.fn(),
    setVolume: vi.fn(),
    close: vi.fn(),
    tick(ms: number) {
      this.now += ms
      vi.advanceTimersByTime(30)
    },
  }
}

let clock: ReturnType<typeof instrument>
let p: Transport
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(track)),
  )
  clock = instrument()
  p = new Transport(() => clock)
})
afterEach(() => {
  p.dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('prepares only the scene, gates both hands at B and stops without advancing the queue', async () => {
  const statuses: string[] = []
  p.subscribe(() => statuses.push(p.snapshot().status))
  const pending = p.playClip(url(103), start, end)
  expect(p.snapshot()).toMatchObject({ status: 'loading', position: start, clipRange })
  await pending
  expect(p.snapshot()).toMatchObject({ status: 'playing', duration: track.durationMs, position: start })
  clock.tick(11900)
  expect(p.snapshot().position).toBe(end - 100)
  for (const [notes, , , horizon] of clock.prepare.mock.calls) {
    expect(notes.map((n) => n.start)).toEqual([start, start, end - 40])
    expect(horizon).toBeLessThanOrEqual(end)
  }
  // No passStart argument means a normal soft release, not a short loop fade.
  expect(clock.strike.mock.calls.map(([n, ...args]) => [n.channel, ...args])).toEqual([
    [0, 0, 11960, 12000],
    [1, 0, 12000, 12000],
    [0, 11960, 12000, 12000],
  ])
  clock.tick(100)
  expect(p.snapshot().status).toBe('idle')
  expect(p.snapshot().clipRange).toBeUndefined()
  expect(statuses).not.toContain('ended')
  clock.tick(24000)
  expect(clock.strike).toHaveBeenCalledTimes(3)
})

it('supersedes a personal loop without changing normal speed, volume or the full track', async () => {
  p.setSpeed(1.25)
  p.setVolume(0.35)
  await p.play(url(103), { start: 0, end: 1000, speed: 0.5, hand: 'left' })
  await p.playClip(url(103), start, end)
  p.setSpeed(0.75)
  p.setHand(url(103), 'left')
  expect(p.snapshot()).toMatchObject({ speed: 1, volume: 0.35, hand: 'both', clipRange })
  expect(p.snapshot().loop).toBeUndefined()
  expect(p.snapshot().duet).toBeUndefined()
  clock.tick(3000)
  p.pause()
  clock.tick(5000)
  await p.play()
  expect(p.snapshot()).toMatchObject({ position: start + 3000, status: 'playing', clipRange })
  p.seek(0)
  expect(p.snapshot().position).toBe(start)
  await p.play(url(103))
  expect(p.snapshot()).toMatchObject({ speed: 1.25, position: 0, status: 'playing' })
  expect(p.snapshot().clipRange).toBeUndefined()
  expect(clock.strike.mock.calls.at(-1)?.[0].start).toBe(0)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('a stopped MIDI fetch and stale sample completions cannot restart or silence another scene', async () => {
  let release!: (response: Response) => void
  vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
  const pending = p.playClip(url(19), 0, 12000)
  p.stop()
  expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true)
  let finish!: () => void
  clock.prepare.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  await p.playClip(url(21), 0, 12000)
  expect(p.snapshot().status).toBe('loading')
  await p.playClip(url(103), start, end)
  expect(clock.prepare.mock.calls[0][4].aborted).toBe(true)
  clock.tick(1000)
  finish()
  release(Response.json(track))
  await pending
  expect(p.snapshot()).toMatchObject({ status: 'playing', position: start + 1000, clipRange })
  expect(clock.strike).toHaveBeenCalledTimes(2)
  clock.tick(12000)
  expect(p.snapshot().status).toBe('idle')
})

it('rejects invalid and preview ranges, and never falls back to playing a full track on error', async () => {
  await p.playClip(url(103).replace('full', 'preview'), 0, 12000)
  await p.playClip(url(103), -1, 12000)
  await p.playClip(url(103), NaN, 12000)
  await p.playClip(url(103), 12000, 12000)
  expect(fetch).not.toHaveBeenCalled()
  await p.playClip(url(103), start, end + 2000)
  expect(p.snapshot()).toMatchObject({ status: 'error', clipRange: { start, end: end + 2000 } })
  expect(clock.strike).not.toHaveBeenCalled()
  await p.playClip(url(103), start, end)
  expect(p.snapshot()).toMatchObject({ status: 'playing', clipRange })
  p.seek(end)
  expect(p.snapshot().status).toBe('idle')
})

it('offers normal playback on the same score while a journal clip is active', () => {
  function Button() {
    const player = usePlayback()
    const score = { id: demoId(103), title: 'Пьеса', owned: true } as Score
    const active = { ...player, current: () => true, playing: true, clipRange, status: 'playing' as const }
    return <PlayButton s={score} p={active} />
  }
  const html = renderToStaticMarkup(<Button />)
  expect(html).toContain('Слушать — Пьеса')
  expect(html).not.toContain('Пауза')
})

it('catalog auditions accept only an opening of up to twelve seconds from the selected source', async () => {
  const preview = url(2).replace('full', 'preview')
  for (const src of [
    preview + '?x',
    preview.replace(demoId(2), '..'),
    '/bad' + preview,
    preview.replace('preview', 'secret'),
  ]) {
    await p.playAudition(src, 12000)
  }
  for (const end of [999, 1000.5, 12001, NaN]) await p.playAudition(preview, end)
  expect(fetch).not.toHaveBeenCalled()
  await p.playAudition(preview, 12000)
  expect(p.snapshot()).toMatchObject({
    status: 'playing',
    clipRange: { start: 0, end: 12000, audition: true },
  })
  expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual([preview])
  clock.tick(12000)
  expect(p.snapshot().status).toBe('idle')
  await p.play(preview)
  expect(p.snapshot()).toMatchObject({ status: 'playing', position: 0, clipRange: undefined })
  await p.playAudition(url(106), 1000)
  expect(p.snapshot().clipRange).toEqual({ start: 0, end: 1000, audition: true })
})

it('a shortened preview fails closed, without a full-track fallback', async () => {
  const preview = url(2).replace('full', 'preview')
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ durationMs: 5000, events: [attack(0)] }))
  await p.playAudition(preview, 12000)
  expect(p.snapshot().status).toBe('error')
  expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual([preview])
  expect(clock.strike).not.toHaveBeenCalled()
})
