import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { damperTime, peakCurve, touch, type Instrument } from './piano'
import { parseTrack, rests } from './track'
import { Transport } from './transport'
import { layers, recording, rootKey } from './keys'
import { calibrate, SampleBank } from './bank'
import { demoId } from '../collections'
import {
  duetExample,
  notesForHand,
  practiceChanged,
  practiceKey,
  readPractice,
  writePractice,
} from './practice'

const preview = JSON.parse(
  readFileSync(new URL('../../../tests/fixtures/preview.json', import.meta.url), 'utf8'),
)
const full = JSON.parse(readFileSync(new URL('../../../tests/fixtures/full.json', import.meta.url), 'utf8'))
// Both hands play the same pitch. Only the right keeps it sounding.
const parts = {
  durationMs: 3000,
  events: [
    { type: 'noteOn', channel: 0, note: 60, velocity: 50, atMs: 0 },
    { type: 'noteOn', channel: 1, note: 60, velocity: 50, atMs: 0 },
    { type: 'noteOff', channel: 1, note: 60, atMs: 1000 },
  ],
}
const fullURL = (n: number) => '/api/media/' + demoId(n) + '/full.json'
// Both channels attack exactly at A and again at B. The B attacks belong
// to the following measure and must be excluded from every scheduled pass.
const fourBars = (end: number) => ({
  durationMs: end * 2,
  events: [0, end].flatMap((atMs) => parts.events.slice(0, 2).map((e) => ({ ...e, atMs }))),
})

class Clock implements Instrument {
  now = 0
  resume = vi.fn(async () => {})
  strike = vi.fn<Instrument['strike']>()
  silence = vi.fn()
  setVolume = vi.fn()
  close = vi.fn()
  tick(ms: number) {
    this.now += ms
    // Let one timer tick through, even for long delays on the audio clock.
    vi.advanceTimersByTime(30)
  }
}

let clock: Clock
let player: Transport
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(preview)),
  )
  clock = new Clock()
  player = new Transport(() => clock)
})
afterEach(() => {
  player.dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('matches the worker fixtures at the tempo change and preview cutoff', () => {
  const { notes } = parseTrack(full)
  expect(notes.map((n) => [n.key, n.start, n.end])).toEqual([
    [60, 0, 3000],
    [64, 0, 3000],
    [67, 0, 3000],
    [71, 1000, 3000],
    [74, 1500, 3000],
    [60, 4000, 8000],
  ])
  expect(parseTrack(preview).notes).toEqual(notes.slice(0, 5).map((n) => ({ ...n, end: 2000 })))
  expect(() => parseTrack({ ...full, durationMs: 2000 })).toThrow()
  expect(() => parseTrack({ ...preview, events: [...preview.events].reverse() })).toThrow()
})

it('does not sustain the same key on a different MIDI channel', () => {
  const { notes } = parseTrack({
    durationMs: 1000,
    events: [
      { type: 'sustain', channel: 0, atMs: 0, value: 64 },
      { type: 'noteOn', channel: 0, note: 60, velocity: 50, atMs: 50 },
      { type: 'noteOn', channel: 1, note: 60, velocity: 50, atMs: 100 },
      { type: 'noteOff', channel: 0, note: 60, atMs: 200 },
      { type: 'noteOn', channel: 1, note: 60, velocity: 0, atMs: 400 },
      { type: 'sustain', channel: 0, atMs: 700, value: 0 },
    ],
  })
  expect(notes.map((n) => [n.channel, n.end])).toEqual([
    [0, 700],
    [1, 400],
  ])
})

it('selects a hand before playback and on pause, preserves the clock and resets on stop or a new URL', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(parts))
  player.setHand('/parts', 'left')
  expect(player.snapshot()).toMatchObject({ status: 'idle', hand: 'left', handRest: false })
  expect(clock.resume).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  await player.play('/parts')
  const played = () => clock.strike.mock.calls.map(([n]) => n.channel)
  expect(played()).toEqual([1])
  clock.tick(200)
  player.pause()
  player.setHand('/parts', 'right')
  expect(player.snapshot()).toMatchObject({ status: 'paused', position: 200, hand: 'right' })
  expect(played()).toEqual([1])
  await player.play()
  expect(played()).toEqual([1, 0])
  clock.now += 120
  player.setHand('/parts', 'both')
  expect(player.snapshot()).toMatchObject({ status: 'playing', position: 320, hand: 'both' })
  expect(played()).toEqual([1, 0, 0, 1])
  expect(fetch).toHaveBeenCalledTimes(1)
  player.setHand('/parts', 'left')
  await player.play('/other')
  expect(player.snapshot()).toMatchObject({ hand: 'both', position: 0 })
  player.setHand('/parts', 'right')
  expect(player.snapshot()).toMatchObject({ status: 'idle', hand: 'right' })
  player.stop()
  expect(player.snapshot().hand).toBe('both')
})

it('includes the printed unison in both solo voices of the Handel prelude', () => {
  const shared = { key: 57, start: 5769, end: 5913, velocity: 62, channel: 0 }
  const adjacent = { ...shared, key: 60 }
  const bass = { ...shared, channel: 1, key: 45 }
  const notes = [shared, adjacent, bass]
  expect(notesForHand(demoId(154), notes, 'left')).toEqual([shared, bass])
  expect(notesForHand(demoId(154), notes, 'right')).toEqual([shared, adjacent])
  expect(notesForHand(demoId(154), notes, 'both')).toBe(notes)
  expect(notesForHand(demoId(155), notes, 'left')).toEqual([bass])
})

it('filters each hand by edition, even when channel 1 changes from upper to lower voice', async () => {
  const played = () => clock.strike.mock.calls.map(([n]) => n.channel)
  for (const [number, right, left] of [
    [163, 1, 2],
    [149, 0, 1],
    [187, 1, 2],
    [183, 0, 1],
    [204, 1, 2],
    [207, 0, 1],
    [213, 0, 1],
    [214, 1, 2],
    [216, 0, 1],
    [222, 1, 2],
    [223, 0, 1],
    [231, 0, 1],
    [234, 0, 1],
    [235, 0, 1],
  ]) {
    const url = fullURL(number)
    const events = parts.events.map((e) => ({ ...e, channel: e.channel === 0 ? right : left }))
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...parts, events }))
    clock.strike.mockClear()
    await player.play(url, { start: 0, end: 2000, speed: 1, hand: 'left' })
    expect(played()).toEqual([left])
    player.setHand(url, 'right')
    expect(played()).toEqual([left, right])
    player.setHand(url, 'both')
    expect(played()).toEqual([left, right, right, left])
  }
})

it('applies the latest hand during MIDI, sample and device loading without stale restarts', async () => {
  let release!: () => void
  const delayed = () =>
    new Promise<void>((done) => {
      release = done
    })
  const prepare = vi.fn<NonNullable<Instrument['prepare']>>().mockReturnValueOnce(delayed())
  Object.assign(clock, { prepare })
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(parts))
  const pending = player.play('/parts')
  player.setHand('/parts', 'left')
  await pending
  expect(prepare.mock.calls[0][0].map((n) => n.channel)).toEqual([1])
  expect(player.snapshot().status).toBe('loading')
  player.setHand('/parts', 'right')
  expect(prepare.mock.calls[0][4].aborted).toBe(true)
  expect(prepare.mock.calls[1][0].map((n) => n.channel)).toEqual([0])
  clock.tick(300)
  release()
  await Promise.resolve()
  expect(player.snapshot()).toMatchObject({ hand: 'right', position: 300, status: 'playing' })
  player.pause()
  clock.resume.mockReturnValueOnce(delayed())
  const resume = player.play()
  player.setHand('/parts', 'left')
  expect(clock.strike).toHaveBeenCalledTimes(1)
  release()
  await resume
  expect(clock.strike.mock.calls.map(([n]) => n.channel)).toEqual([0, 1])
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('keeps a silent solo in A–B running and restores the sounding hand at the current beat', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(parts))
  player.setHand('/parts', 'left')
  const loop = { start: 1000, end: 2000 }
  await player.play('/parts', { ...loop, speed: 0.5 })
  clock.tick(2150)
  expect(player.snapshot()).toMatchObject({ status: 'playing', handRest: true, position: 1075, loop })
  expect(clock.strike).not.toHaveBeenCalled()
  player.setHand('/parts', 'right')
  expect(player.snapshot()).toMatchObject({ handRest: false, position: 1075, loop, speed: 0.5 })
  expect(clock.strike.mock.calls[0].slice(1)).toEqual([0, 4000, 4000, 2000])
  player.setHand('/parts', 'left')
  expect(player.snapshot().handRest).toBe(true)
  player.pause()
  expect(player.snapshot().handRest).toBe(false)
  await player.play()
  expect(player.snapshot().handRest).toBe(true)
  player.endPractice()
  expect(player.snapshot()).toMatchObject({ hand: 'left', loop: undefined, handRest: false })
})

it('restores a solo before the first note and plays both hands on previews, examples and other editions', async () => {
  vi.mocked(fetch).mockImplementation(async () => Response.json(parts))
  const url = '/api/media/' + demoId(106) + '/full.json'
  const practice = { start: 0, end: 2000, speed: 0.75, hand: 'left' } as const
  await player.play(url, practice)
  expect(player.snapshot()).toMatchObject({ hand: 'left', speed: 0.75, loop: { start: 0, end: 2000 } })
  expect(clock.strike.mock.calls.map(([n]) => n.channel)).toEqual([1])
  player.stop()
  await player.play(url, { ...practice, hand: 'right' })
  expect(player.snapshot().hand).toBe('right')
  expect(clock.strike.mock.calls.at(-1)?.[0].channel).toBe(0)
  await player.play(url, { ...practice, example: true })
  expect(player.snapshot()).toMatchObject({ hand: 'both', loop: { example: true } })
  for (const other of [url.replace('full', 'preview'), '/api/media/' + demoId(109) + '/full.json']) {
    clock.strike.mockClear()
    await player.play(other, practice)
    expect(player.snapshot().hand).toBe('both')
    expect(clock.strike.mock.calls.map(([n]) => n.channel)).toEqual([0, 1])
  }
})

it('preserves the shared marker and requested solo until explicit adoption as a personal exercise', async () => {
  vi.mocked(fetch).mockImplementation(async () => Response.json(parts))
  const url = '/api/media/' + demoId(107) + '/full.json'
  const exercise = { start: 0, end: 2000, speed: 0.75, hand: 'left', example: 'shared' } as const
  await player.play(url, exercise)
  expect(clock.strike.mock.calls.map(([n]) => n.channel)).toEqual([1])
  expect(player.snapshot()).toMatchObject({ hand: 'left', speed: 0.75, loop: { example: 'shared' } })
  player.pause()
  player.setHand(url, 'right')
  player.setSpeed(0.5)
  await player.play()
  expect(player.snapshot()).toMatchObject({ hand: 'right', speed: 0.5, loop: { example: 'shared' } })
  await player.play(url, { ...exercise, hand: 'right', example: false })
  expect(player.snapshot().loop).toEqual({ start: 0, end: 2000 })
  expect(player.snapshot().hand).toBe('right')
  await player.play(url, { ...exercise, hand: undefined })
  expect(player.snapshot().hand).toBe('both')
  await player.play('/api/media/' + demoId(109) + '/full.json', exercise)
  expect(player.snapshot().hand).toBe('both')
})

it.each([
  [106, 5143, 3857, 0.5],
  [107, 5143, 3857, 0.5],
  [108, 12000, 9000, 0.75],
])(
  'queues only the accompaniment at B while the model is still audible in edition %i',
  async (id, end, ready, speed) => {
    const hand = id === 107 ? 'right' : 'left'
    const channel = hand === 'right' ? 0 : 1
    const example = duetExample(demoId(id), hand)
    expect(example).toEqual({ start: 0, end, speed, example: 'duet', hand })
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(fourBars(end)))
    await player.play(fullURL(id), example)
    const played = () => clock.strike.mock.calls.map(([n]) => n.channel)
    expect(played()).toEqual([0, 1])
    expect(player.snapshot()).toMatchObject({ hand: 'both', duet: { hand, stage: 'listen' } })
    clock.tick(ready / speed)
    expect(player.snapshot().duet?.stage).toBe('ready')
    const boundary = end / speed
    clock.tick(boundary - clock.now - 100)
    expect(played()).toEqual([0, 1, channel])
    expect(clock.strike.mock.calls[2].slice(1)).toEqual([boundary, 2 * boundary, 2 * boundary, boundary])
    expect(player.snapshot()).toMatchObject({ hand: 'both', duet: { hand, stage: 'ready' } })
    clock.tick(100)
    expect(player.snapshot()).toMatchObject({ position: 0, hand, duet: { hand, stage: 'play' } })
    clock.tick(2 * boundary + 20)
    expect(played()).toEqual([0, 1, channel, channel])
    expect(clock.strike.mock.calls.every(([note]) => note.start === 0)).toBe(true)
    expect(player.snapshot().position).toBeCloseTo(20 * speed)
    expect(fetch).toHaveBeenCalledTimes(1)
  },
)

it.each([
  [106, 5, 5143, 9000, 10286, 0.5],
  [107, 5, 5143, 9000, 10286, 0.5],
  [108, 5, 12000, 21000, 24000, 0.75],
  [106, 3, 2571, 6429, 7714, 0.5],
  [107, 3, 2571, 6429, 7714, 0.5],
  [108, 3, 6000, 15000, 18000, 0.75],
])(
  'edition %i from bar %i plays both hands and counts in on the fourth bar',
  async (id, first, start, ready, end, speed) => {
    const phrase = duetExample(demoId(id), 'left', undefined, first)
    expect(phrase).toEqual({ start, end, hand: 'left', speed, example: 'duet' })
    const events = [0, start, end].flatMap((atMs) => parts.events.slice(0, 2).map((e) => ({ ...e, atMs })))
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ durationMs: end + 1000, events }))
    const url = fullURL(id)
    await player.play(url, phrase)
    expect(player.snapshot()).toMatchObject({ position: start, hand: 'both', duet: { stage: 'listen' } })
    const played = () => clock.strike.mock.calls.map(([n]) => [n.start, n.channel])
    expect(played()).toEqual([
      [start, 0],
      [start, 1],
    ])
    clock.tick((ready - start - 1) / speed)
    expect(player.snapshot().duet?.stage).toBe('listen')
    clock.tick(1 / speed)
    expect(player.snapshot().duet?.stage).toBe('ready')
    const boundary = (end - start) / speed
    clock.tick(boundary - clock.now - 100)
    expect(played()).toEqual([
      [start, 0],
      [start, 1],
      [start, 1],
    ])
    expect(clock.strike.mock.calls.at(-1)?.[1]).toBeCloseTo(boundary)
    clock.tick(100)
    expect(player.snapshot()).toMatchObject({ position: start, hand: 'left', duet: { stage: 'play' } })
    player.pause()
    player.setSpeed(1)
    await player.play(url, duetExample(demoId(id), 'right', 1, first))
    expect(player.snapshot()).toMatchObject({
      position: start,
      status: 'paused',
      hand: 'both',
      duet: { stage: 'listen', hand: 'right' },
    })
    await player.play(url, duetExample(demoId(id), 'right', 1, 1))
    expect(player.snapshot()).toMatchObject({ position: 0, speed: 1, status: 'paused' })
    expect(clock.strike).toHaveBeenCalledTimes(3)
    await player.play()
    expect(played().slice(-2)).toEqual([
      [0, 0],
      [0, 1],
    ])
    expect(fetch).toHaveBeenCalledTimes(1)
  },
)

it('keeps the audible stage across pause, seek and tempo edits and starts the model again only on request', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(fourBars(5143)))
  const url = fullURL(106)
  const example = duetExample(demoId(106))
  await player.play(url, example)
  clock.tick(8000)
  player.pause()
  expect(player.snapshot()).toMatchObject({ position: 4000, duet: { stage: 'ready' } })
  player.seek(0)
  expect(player.snapshot().duet?.stage).toBe('listen')
  player.seek(4943)
  player.setSpeed(1)
  await player.play()
  expect(player.snapshot()).toMatchObject({ position: 4943, duet: { stage: 'ready' } })
  clock.tick(100)
  // The hardware clock crosses the boundary before the next timer tick.
  clock.now += 112
  clock.strike.mockClear()
  player.setSpeed(0.75)
  expect(player.snapshot()).toMatchObject({ hand: 'left', position: 12, duet: { stage: 'play' } })
  player.pause()
  player.seek(0)
  await player.play()
  expect(clock.strike.mock.calls.map(([n]) => n.channel)).toEqual([1, 1])
  await player.play(url, duetExample(demoId(106), 'right', 0.75))
  expect(player.snapshot()).toMatchObject({
    position: 0,
    hand: 'both',
    duet: { stage: 'listen', hand: 'right' },
  })
  clock.tick(7000)
  expect(player.snapshot().hand).toBe('right')
  player.endPractice()
  expect(player.snapshot()).toMatchObject({
    status: 'paused',
    hand: 'both',
    speed: 1,
    loop: undefined,
    duet: undefined,
  })
})

it('preserves the answer when its samples load late and lets a manual hand change cancel the guide', async () => {
  const url = fullURL(106)
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(fourBars(5143)))
  await player.play(url, duetExample(demoId(106)))
  let release!: () => void
  const prepare = vi.fn<NonNullable<Instrument['prepare']>>().mockReturnValueOnce(
    new Promise<void>((ready) => {
      release = ready
    }),
  )
  Object.assign(clock, { prepare })
  clock.strike.mockClear()
  clock.tick(10300)
  expect(player.snapshot()).toMatchObject({ status: 'loading', position: 7, duet: { stage: 'play' } })
  clock.tick(500)
  release()
  await Promise.resolve()
  expect(clock.strike.mock.calls.map(([n]) => n.channel)).toEqual([1])
  player.setHand(url, 'both')
  expect(player.snapshot()).toMatchObject({ hand: 'both', duet: undefined, loop: { example: true } })
  expect(clock.strike.mock.calls.map(([n]) => n.channel)).toEqual([1, 0, 1])
  await player.play(url, duetExample(demoId(106)))
  player.setHand(url, 'both')
  clock.tick(10300)
  expect(player.snapshot()).toMatchObject({ hand: 'both', duet: undefined, loop: { example: true } })
})

it('restricts guided hand changes to reviewed phrases and requires both channels', async () => {
  const example = duetExample(demoId(106))!
  expect(duetExample(demoId(105))).toBeUndefined()
  expect(duetExample(demoId(106), 'left', 2)).toBeUndefined()
  expect(duetExample(demoId(106), 'left', 1, 9)).toBeUndefined()
  await player.play(fullURL(106).replace('full', 'preview'), example)
  await player.play(fullURL(105), example)
  await player.play(fullURL(108), example)
  await player.play(fullURL(106), { ...example, end: 5144 })
  await player.play(fullURL(106), { ...example, start: 5144, end: 10286 })
  await player.play(fullURL(106), { ...example, end: 10286 })
  await player.play(fullURL(106), { ...example, hand: 'both' })
  expect(fetch).not.toHaveBeenCalled()
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ durationMs: 12000, events: [parts.events[0]] }))
  await player.play(fullURL(106), example)
  expect(player.snapshot()).toMatchObject({ status: 'error', duet: undefined, loop: undefined })
  expect(clock.strike).not.toHaveBeenCalled()
})

it('shows only long solo rests in real time, including after a seek or loop wrap', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({
      durationMs: 4000,
      events: [{ type: 'noteOn', channel: 1, note: 60, velocity: 50, atMs: 2000 }],
    }),
  )
  player.setHand('/parts', 'left')
  await player.play('/parts', { start: 0, end: 4000, speed: 1 })
  expect(player.snapshot().handRest).toBe(true)
  player.setSpeed(1.5)
  expect(player.snapshot().handRest).toBe(false)
  player.setSpeed(1)
  clock.tick(2000)
  expect(player.snapshot().handRest).toBe(false)
  clock.tick(2100)
  expect(player.snapshot().handRest).toBe(true)
  player.seek(3000)
  expect(player.snapshot().handRest).toBe(false)
  player.seek(100)
  expect(player.snapshot().handRest).toBe(true)
  player.setHand('/parts', 'both')
  expect(player.snapshot().handRest).toBe(false)
})

it('combines rests across B and A and respects longer notes under shorter ones', () => {
  const note = { channel: 0, key: 60, velocity: 50 }
  const gaps = rests(
    [
      { ...note, start: 1800, end: 3200 },
      { ...note, key: 64, start: 2100, end: 2200 },
    ],
    6000,
    { start: 1000, end: 4000 },
  )
  expect(gaps).toEqual([
    { start: 1000, end: 1800, length: 1600 },
    { start: 3200, end: 4000, length: 1600 },
  ])
})

it('keeps a shared pitch sounding until its final overlapping release', () => {
  const { notes } = parseTrack({
    durationMs: 1200,
    events: [
      { type: 'noteOn', channel: 0, note: 64, velocity: 62, atMs: 0 },
      { type: 'noteOn', channel: 0, note: 64, velocity: 86, atMs: 300 },
      { type: 'noteOff', channel: 0, note: 64, atMs: 450 },
      { type: 'noteOff', channel: 0, note: 64, atMs: 950 },
    ],
  })
  expect(notes.map((n) => [n.start, n.end])).toEqual([
    [0, 300],
    [300, 950],
  ])
})

it('only starts on play, restores ringing notes on seek, stops exactly at the cutoff', async () => {
  expect(clock.resume).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  await player.play('/preview')
  expect(clock.strike).toHaveBeenCalledTimes(3)
  clock.tick(900)
  expect(clock.strike.mock.calls.at(-1)?.slice(1)).toEqual([1000, 2000, 2000])
  player.pause()
  expect(clock.silence).toHaveBeenCalled()
  clock.tick(500)
  expect(player.snapshot()).toMatchObject({ status: 'paused', position: 900 })
  player.seek(1600)
  clock.strike.mockClear()
  await player.play()
  expect(clock.strike).toHaveBeenCalledTimes(5)
  expect(clock.strike.mock.calls[0]?.slice(1)).toEqual([-200, 1800, 1800])
  clock.tick(400)
  expect(player.snapshot()).toMatchObject({ status: 'ended', position: 2000 })
  expect(vi.getTimerCount()).toBe(0)
  await player.play('/preview')
  expect(player.snapshot().position).toBe(0)
  expect(fetch).toHaveBeenCalledTimes(1)
  player.stop()
  expect(player.snapshot()).toMatchObject({ status: 'idle', duration: 0 })
  expect(vi.getTimerCount()).toBe(0)
})

it('starts at a review timestamp without playing earlier notes or skipping to the next attack', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(full))
  const pending = player.playFrom('/score', 3000)
  expect(player.snapshot()).toMatchObject({ status: 'loading', position: 3000 })
  expect(clock.strike).not.toHaveBeenCalled()
  await pending
  expect(player.snapshot()).toMatchObject({ status: 'playing', position: 3000 })
  // The pedal was released exactly at the requested instant. Silence is part of the track.
  expect(clock.strike).not.toHaveBeenCalled()
  clock.tick(820)
  expect(clock.strike).not.toHaveBeenCalled()
  clock.tick(100)
  expect(clock.strike).toHaveBeenCalledTimes(1)
  expect(clock.strike.mock.calls[0].slice(1)).toEqual([1000, 5000, 5000])
  clock.strike.mockClear()
  // Before the pedal release there are still five sounding notes, restored at their original offsets.
  await player.playFrom('/score', 2500)
  expect(clock.strike).toHaveBeenCalledTimes(5)
  expect(clock.strike.mock.calls.every(([, , release]) => release === clock.now + 500)).toBe(true)
  clock.strike.mockClear()
  await player.playFrom('/score', 8000)
  expect(player.snapshot()).toMatchObject({ status: 'ended', position: 8000 })
  expect(clock.strike).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('keeps an exact review timestamp on pause during loading and discards late positions', async () => {
  let release!: () => void
  clock.resume.mockReturnValueOnce(
    new Promise<void>((ready) => {
      release = ready
    }),
  )
  const old = player.playFrom('/review', 1300)
  player.pause()
  clock.tick(800)
  expect(player.snapshot()).toMatchObject({ status: 'paused', position: 1300 })
  await player.play()
  expect(player.snapshot()).toMatchObject({ status: 'playing', position: 1300 })
  await player.playFrom('/review', 1700)
  release()
  await old
  expect(player.snapshot()).toMatchObject({ status: 'playing', position: 1700 })
  await player.playFrom('/review', NaN)
  clock.tick(50)
  expect(player.snapshot().position).toBe(1750)
})

it('never publishes a stale ended status or a jump to zero when revisiting a completed track', async () => {
  await player.play('/preview')
  clock.tick(2000)
  expect(player.snapshot().status).toBe('ended')
  const updates: [string, number][] = []
  const unsubscribe = player.subscribe(() => {
    const { status, position } = player.snapshot()
    updates.push([status, position])
  })
  await player.playFrom('/preview', 1250)
  unsubscribe()
  expect(updates[0]).toEqual(['loading', 1250])
  expect(updates.at(-1)).toEqual(['playing', 1250])
  expect(updates.every(([status, ms]) => status !== 'ended' && ms === 1250)).toBe(true)
})

it('leaves duet mode and clears pending accompaniment on a review jump within the same file', async () => {
  const url = fullURL(106)
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(fourBars(5143)))
  await player.play(url, duetExample(demoId(106)))
  clock.tick(10300)
  expect(player.snapshot().hand).toBe('left')
  clock.strike.mockClear()
  await player.playFrom(url, 5143)
  expect(player.snapshot()).toMatchObject({
    status: 'playing',
    position: 5143,
    hand: 'both',
    speed: 1,
    loop: undefined,
    duet: undefined,
  })
  expect(clock.strike.mock.calls.map(([n]) => [n.start, n.channel])).toEqual([
    [5143, 0],
    [5143, 1],
  ])
  clock.tick(5143)
  expect(player.snapshot().status).toBe('ended')
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('applies speed without position drift and clamps invalid controls', async () => {
  await player.play('/preview')
  clock.tick(300)
  player.setSpeed(0.1)
  clock.tick(200)
  expect(player.snapshot()).toMatchObject({ position: 400, speed: 0.5 })
  player.setSpeed(2)
  player.setVolume(0)
  expect(clock.setVolume).toHaveBeenLastCalledWith(0)
  clock.tick(400)
  expect(player.snapshot().position).toBeCloseTo(1000)
  expect(player.snapshot().speed).toBe(1.5)
  player.seek(-120)
  expect(player.snapshot().position).toBe(0)
  player.seek(Infinity)
  expect(player.snapshot().position).toBe(0)
  player.seek(3000)
  expect(player.snapshot().status).toBe('ended')
})

it('discards late responses after a score switch or stop', async () => {
  let resolve!: (response: Response) => void
  vi.mocked(fetch).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const older = player.play('/old')
  await player.play('/new')
  resolve(Response.json(full))
  await older
  expect(player.snapshot().duration).toBe(2000)
  const pending = player.play('/another')
  player.stop()
  await pending
  expect(player.snapshot().status).toBe('idle')
  expect(clock.strike).toHaveBeenCalledTimes(3)
})

it('can retry a failed file load and an unavailable audio device', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 404 }))
  await player.play('/preview')
  expect(player.snapshot().status).toBe('error')
  clock.resume.mockRejectedValueOnce(new Error('Audio blocked'))
  await player.play()
  expect(player.snapshot().status).toBe('error')
  await player.play()
  expect(player.snapshot()).toMatchObject({ status: 'playing', error: '' })
})

it('covers the piano with stereo recordings no further than a semitone away', () => {
  for (let key = 21; key <= 108; key++) {
    expect(Math.abs(rootKey(key) - key)).toBeLessThanOrEqual(1)
    expect(recording(key, 1).rate * 2 ** (rootKey(key) / 12)).toBeCloseTo(2 ** (key / 12))
  }
  expect(rootKey(0)).toBe(21)
  expect(rootKey(127)).toBe(108)
  const paths = new Set<string>()
  for (let velocity = 1; velocity <= 127; velocity++) {
    paths.add(recording(69, velocity).path)
    expect(touch(velocity)).toBeGreaterThan(touch(velocity - 1))
  }
  expect(paths.size).toBe(layers.length)
  expect(damperTime(36)).toBeGreaterThan(damperTime(67))
})

it('ignores malformed bookmarks, out-of-range positions and unknown practice tempos', () => {
  const saved = { start: 2000, end: 3400, speed: 0.75 }
  const getItem = vi.fn().mockReturnValue(JSON.stringify(saved))
  vi.stubGlobal('localStorage', { getItem })
  expect(readPractice('user.edition', 4000)).toEqual(saved)
  expect(getItem).toHaveBeenCalledWith('user.edition')
  expect(readPractice('user.edition', 3300)).toBeUndefined()
  for (const bad of [{ start: -1 }, { start: 2500 }, { end: 2400 }, { speed: 0.3 }]) {
    getItem.mockReturnValueOnce(JSON.stringify({ ...saved, ...bad }))
    expect(readPractice('user.edition', 4000)).toBeUndefined()
  }
  getItem.mockReturnValueOnce('{')
  expect(readPractice('user.edition', 4000)).toBeUndefined()
})

it('persists hands only for verified editions and never replaces an exercise with an editorial example', () => {
  const store = new Map<string, string>()
  const dispatchEvent = vi.fn()
  vi.stubGlobal('window', { dispatchEvent })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  })
  const loop = { start: 0, end: 2000, speed: 0.75 }
  const key = practiceKey('guest', demoId(107))
  writePractice(key, { ...loop, hand: 'right' })
  const saved = readPractice(key, 3000)
  expect(saved).toEqual({ ...loop, hand: 'right', updatedAt: Date.now() })
  expect(readPractice(practiceKey('buyer', demoId(107)), 3000)).toBeUndefined()
  vi.advanceTimersByTime(60000)
  writePractice(key, { ...loop, hand: 'left', example: true })
  writePractice(key, { ...loop, hand: 'left', example: 'shared' })
  writePractice(key, duetExample(demoId(107))!)
  expect(readPractice(key, 3000)).toEqual(saved)
  expect(dispatchEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: practiceChanged }))
  for (const n of [
    16, 19, 34, 53, 101, 102, 103, 104, 105, 106, 107, 108, 120, 122, 123, 124, 125, 126, 127, 128, 129, 130,
  ]) {
    const id = practiceKey('buyer', demoId(n))
    for (const hand of [undefined, 'unknown', 'left', 'right']) {
      store.set(id, JSON.stringify({ ...loop, hand }))
      expect(readPractice(id, 3000)?.hand).toBe(hand === 'left' || hand === 'right' ? hand : 'both')
    }
  }
  const unsupported = practiceKey('guest', demoId(100))
  store.set(unsupported, JSON.stringify({ ...loop, hand: 'left' }))
  expect(readPractice(unsupported, 3000)?.hand).toBeUndefined()
  writePractice(unsupported, { ...loop, hand: 'right' })
  expect(JSON.parse(store.get(unsupported)!)).not.toHaveProperty('hand')
})

it('keeps quiet passages linear and leaves headroom for loud chords', () => {
  const curve = peakCurve()
  expect(curve[4096]).toBe(0)
  expect(curve[4096 + 512]).toBe(0.5)
  expect(curve[4096 - 512]).toBe(-0.5)
  expect(Math.max(...curve)).toBeCloseTo(0.95)
  expect(Math.min(...curve)).toBeCloseTo(-0.95)
})

it('preserves the melody when opposite microphone polarities are folded to mono', () => {
  const left = new Float32Array([0.2, -0.15, 0.1, -0.1])
  const right = new Float32Array([-0.15, 0.16, -0.09, 0.1])
  const recording = {
    getChannelData: (i: number) => (i ? right : left),
    length: 4,
    sampleRate: 44100,
  } as AudioBuffer
  const trim = calibrate(recording)
  expect(((left[0] + right[0]) * trim) / 2).toBeGreaterThan(0.08)
  expect(left[0]).not.toBe(right[0])
  left.fill(0)
  expect(() => calibrate(recording)).toThrow()
})

it('deduplicates nearby keys, warms the next phrase and reuses decoded audio on a seek', async () => {
  const decoded = {
    sampleRate: 8000,
    length: 8000,
    numberOfChannels: 2,
    getChannelData: () => new Float32Array(8000).fill(0.1),
  }
  const decodeAudioData = vi.fn(async () => decoded)
  const bank = new SampleBank({ decodeAudioData } as unknown as AudioContext)
  const notes = [59, 60, 61, 64, 69].map((key, i) => ({
    key,
    channel: 0,
    velocity: 60,
    start: [0, 0, 0, 3000, 6000][i],
    end: 8000,
  }))
  const request = new AbortController()
  await bank.prepare(notes, 0, 0, 1000, request.signal)
  expect(decodeAudioData).toHaveBeenCalledTimes(2)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(bank.get(notes[0]).buffer).toBe(bank.get(notes[1]).buffer)
  expect(bank.get(notes[2]).trim).toBeCloseTo(1)
  expect(bank.prepare(notes, 0, 0, 1000, new AbortController().signal)).toBeUndefined()
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('freezes the playhead for late samples, honours cancellation and resumes at the same note', async () => {
  let release!: () => void
  const delayed = () =>
    new Promise<void>((done) => {
      release = done
    })
  const prepare = vi.fn<NonNullable<Instrument['prepare']>>().mockReturnValueOnce(delayed())
  Object.assign(clock, { prepare })
  await player.play('/preview')
  clock.tick(900)
  expect(player.snapshot()).toMatchObject({ status: 'loading', position: 0 })
  player.pause()
  expect(prepare.mock.calls[0][4].aborted).toBe(true)
  release()
  await Promise.resolve()
  expect(clock.strike).not.toHaveBeenCalled()
  await player.play()
  expect(clock.strike).toHaveBeenCalledTimes(3)
  prepare.mockReturnValueOnce(delayed())
  clock.tick(900)
  clock.tick(1000)
  expect(player.snapshot()).toMatchObject({ status: 'loading', position: 900 })
  release()
  await Promise.resolve()
  expect(player.snapshot()).toMatchObject({ status: 'playing', position: 900 })
  expect(clock.strike.mock.calls.at(-1)?.slice(1)).toEqual([2900, 3900, 3900])
})

it('prequeues repeated attacks, includes pedal sustains at A and excludes notes starting at B', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(full))
  await player.play('/full', { start: 500, end: 1500, speed: 0.5 })
  expect(clock.strike).toHaveBeenCalledTimes(3)
  expect(clock.strike.mock.calls[0].slice(1)).toEqual([-1000, 2000, 2000, 0])
  clock.tick(1900)
  expect(clock.strike.mock.calls.map(([n]) => n.key)).toEqual([60, 64, 67, 71, 60, 64, 67])
  // A note sustained over A must retain the old onset for the sample offset,
  // but must not begin sounding until the second pass at 2000 ms.
  expect(clock.strike.mock.calls[4].slice(1)).toEqual([1000, 4000, 4000, 2000])
  clock.tick(100)
  expect(player.snapshot()).toMatchObject({ status: 'playing', position: 500 })
  expect(clock.strike).toHaveBeenCalledTimes(7)
  clock.tick(8200)
  expect(player.snapshot()).toMatchObject({ status: 'playing', position: 600 })
  expect(clock.strike.mock.calls.at(-1)?.slice(1)).toEqual([9000, 12000, 12000, 10000])
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('keeps the selection on seek, pause and tempo changes and restores normal playback on exit', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(full))
  await player.play('/full', { start: 4000, end: 8000, speed: 0.75 })
  clock.tick(1200)
  player.pause()
  expect(player.snapshot()).toMatchObject({ status: 'paused', position: 4900 })
  player.setSpeed(1.5)
  player.seek(0)
  expect(player.snapshot().position).toBe(4000)
  await player.play()
  clock.tick(2800)
  expect(player.snapshot()).toMatchObject({ status: 'playing', position: 4200 })
  player.endPractice()
  expect(vi.getTimerCount()).toBe(0)
  expect(player.snapshot()).toMatchObject({ status: 'paused', speed: 1, loop: undefined, position: 4200 })
  await player.play()
  clock.tick(3800)
  expect(player.snapshot().status).toBe('ended')
  await player.play('/full', { start: 500, end: 1500, speed: 0.5 })
  await player.play('/preview')
  expect(player.snapshot()).toMatchObject({ duration: 2000, speed: 1, loop: undefined, position: 0 })
})

it('rejects a silent segment, allows recovery, and cancels an in-flight practice request on exit', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(full))
  await player.play('/full', { start: 3000, end: 4000, speed: 1 })
  expect(player.snapshot().status).toBe('error')
  expect(clock.strike).not.toHaveBeenCalled()
  await player.play('/full', { start: 0, end: 2000, speed: 1 })
  expect(player.snapshot().status).toBe('playing')
  const request = player.play('/other', { start: 0, end: 1000, speed: 0.5 })
  player.endPractice()
  await request
  expect(player.snapshot()).toMatchObject({ status: 'paused', loop: undefined, speed: 1 })
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps a solo for page jumps in the same edition only and resets it for reviews', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(parts)).mockResolvedValueOnce(Response.json(parts))
  player.setHand('/parts', 'left')
  await player.playFrom('/parts', 100, 'page')
  expect(player.snapshot().hand).toBe('left')
  await player.playFrom('/parts', 200)
  expect(player.snapshot().hand).toBe('both')
  player.setHand('/parts', 'right')
  await player.playFrom('/another', 200, 'page')
  expect(player.snapshot().hand).toBe('both')
})
