import { Piano, type Instrument } from './piano'
import { parseTrack, rests, type Track, type Note } from './track'
import {
  duetCue,
  handChannels,
  handForEdition,
  speeds,
  validSegment,
  type Duet,
  type Hand,
  type Practice,
  type Segment,
} from './practice'

export type { Hand } from './practice'

type Clip = Segment & { audition?: true }

interface Playback {
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'
  position: number
  duration: number
  volume: number
  speed: number
  hand: Hand
  handRest: boolean
  loop?: Segment & { example?: Practice['example'] }
  clipRange?: Clip
  duet?: Duet
  error: string
}

const initial: Playback = {
  status: 'idle',
  position: 0,
  duration: 0,
  volume: 0.75,
  speed: 1,
  hand: 'both',
  handRest: false,
  error: '',
}

const fullEdition = (url = '') => /^\/api\/media\/([^/]+)\/full\.json$/.exec(url)?.[1] ?? ''

async function load(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('MIDI unavailable')
  return parseTrack(await response.json())
}

export class Transport {
  private readonly instrumentFactory: () => Instrument
  private readonly listeners = new Set<() => void>()
  private state = initial
  private instrument?: Instrument
  private request?: AbortController
  private timer?: ReturnType<typeof setInterval>
  private url?: string
  private track?: Track
  private section?: Note[]
  private activeNotes?: Note[]
  private gaps: ReturnType<typeof rests> = []
  private gapIndex = 0
  private normalSpeed?: number
  private origin = 0
  private pass = 0
  private cursor = 0

  constructor(instrumentFactory: () => Instrument = () => new Piano()) {
    this.instrumentFactory = instrumentFactory
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  snapshot = () => this.state

  private update(patch: Partial<Playback>) {
    const next = { ...this.state, ...patch }
    next.handRest =
      next.status === 'playing' &&
      next.hand !== 'both' &&
      (!patch.hand || !!next.duet) &&
      this.inRest(next.position, next.speed)
    this.state = next
    this.listeners.forEach((listener) => listener())
  }

  private inRest(position: number, speed: number) {
    if (position < this.state.position) this.gapIndex = 0
    while (this.gapIndex < this.gaps.length && this.gaps[this.gapIndex].end <= position) this.gapIndex++
    const gap = this.gaps[this.gapIndex]
    return !!gap && gap.start <= position && gap.length >= 1500 * speed
  }

  private halt() {
    this.request?.abort()
    this.request = undefined
    this.activeNotes = undefined
    this.gaps = []
    this.gapIndex = 0
    clearInterval(this.timer)
    this.instrument?.silence()
  }

  play = (url?: string, practice?: Practice) => this.start(url, { practice })

  // Set the starting position before loading the track or its samples. Seeking
  // after play() could leak the initial chord or race a second review request.
  playFrom = (url: string, ms: number, source?: 'page') => this.start(url, { from: ms, source })

  playClip = (url: string, start: number, end: number) => this.start(url, { clip: { start, end } })

  // Mark catalog auditions explicitly. A minuet comparison can be mounted
  // behind the dialog and must not take control of the same edition.
  playAudition = (url: string, end: number) => this.start(url, { clip: { start: 0, end, audition: true } })

  private async start(
    url: string | undefined,
    { practice, from, clip, source }: { practice?: Practice; from?: number; clip?: Clip; source?: 'page' },
  ) {
    // Only a bare play() resumes a paused clip. Opening the normal player for
    // the same edition must leave the scene, including during sample loading.
    const leaveClip = !!this.state.clipRange && (url !== undefined || !!practice)
    url ??= this.url
    if (!url || (from !== undefined && !Number.isFinite(from))) return
    const reset = url !== this.url || from !== undefined || !!clip || leaveClip
    const resume = !practice && !reset
    if (resume && this.state.status === 'playing') return
    if (practice && (!validSegment(practice, 900_000) || !speeds.includes(practice.speed))) return
    const edition = fullEdition(url)
    if (clip?.audition) {
      if (
        !/^\/api\/media\/[a-zA-Z0-9-]{1,128}\/(?:preview|full)\.json$/.test(url) ||
        clip.start !== 0 ||
        !validSegment(clip, 12_000)
      )
        return
    } else if (clip && (!edition || !validSegment(clip, 900_000))) return
    let duet: Duet | undefined
    if (practice?.example === 'duet') {
      if (practice.hand !== 'left' && practice.hand !== 'right') return
      const cue = duetCue(edition, practice)
      if (!cue) return
      duet = { stage: 'listen', hand: practice.hand, cue }
    }
    this.halt()
    // Publish one loading snapshot. A subscriber must never see a new
    // position with the old track's status, especially after 'ended'.
    let change: Partial<Playback> = {}
    if (reset) {
      // Only a page jump in this same edition keeps the listener's part.
      // A review link, duet or shared example has its own listening context.
      const keepHand = source === 'page' && url === this.url && !this.state.loop?.example && !this.state.duet
      if (url !== this.url) this.track = undefined
      this.url = url
      change = this.clearSection(keepHand ? this.state.hand : 'both', clip?.start ?? Math.max(0, from ?? 0))
    } else if (resume && this.state.duration && this.state.position >= this.state.duration) {
      change.position = 0
    }
    if (clip) {
      this.normalSpeed = change.speed
      change = { ...change, clipRange: clip, speed: 1 }
    } else if (practice) {
      const { start, end, speed } = practice
      this.normalSpeed ??= change.speed ?? this.state.speed
      const loop = practice.example ? { start, end, example: practice.example } : { start, end }
      // Recheck the actual destination. A saved loop may have been passed to
      // another edition, whose tracks need not correspond to the two hands.
      let hand = change.hand ?? (this.state.duet ? 'both' : this.state.hand)
      if (practice.example === true || duet) hand = 'both'
      else if (practice.example === 'shared' || practice.hand !== undefined) {
        hand = handForEdition(edition, practice.hand) ?? 'both'
      }
      change = { ...change, loop, position: start, speed, hand, duet }
      // Changing the selected phrase or partner on pause should not start
      // the piano. A deliberate restart of the same model still plays it.
      const previous = this.state.duet
      if (
        duet &&
        previous &&
        !reset &&
        this.state.status === 'paused' &&
        (duet.cue !== previous.cue || duet.hand !== previous.hand)
      ) {
        this.section = undefined
        this.update({ ...change, status: 'paused', error: '' })
        return
      }
    }
    const request = new AbortController()
    this.request = request
    this.update({ ...change, status: 'loading', error: '' })
    try {
      // Start the context in the user's click handler, before awaiting HTTP.
      this.instrument ??= this.instrumentFactory()
      this.instrument.setVolume(this.state.volume)
      const [, track] = await Promise.all([this.instrument.resume(), this.track ?? load(url, request.signal)])
      if (request.signal.aborted) return
      this.track = track
      const { loop, clipRange } = this.state
      const range = loop ?? clipRange
      if (range) {
        // The sample bank looks ahead further than the scheduler. Give both
        // only notes sounding inside this half-open interval.
        this.section = track.notes.filter(
          (n) => n.start < range.end && n.end > range.start && n.end > n.start,
        )
        if (!validSegment(range, track.durationMs) || !this.section.length) {
          if (clipRange) {
            this.fail('Этот отрывок недоступен. Выберите другую запись.')
            return
          }
          this.fail('В этом фрагменте нет звучащих нот. Измените границы повтора.', this.clearSection())
          return
        }
        if (this.state.duet) {
          const channels = new Set(this.section.map((n) => n.channel))
          const { right, left } = handChannels(edition)
          if (channels.size !== 2 || !channels.has(right) || !channels.has(left)) {
            this.fail('Для дуэта нужны обе партии. Откройте полную запись менуэта.', this.clearSection())
            return
          }
        }
      }
      this.begin(Math.min(this.state.position, track.durationMs))
    } catch {
      if (!request.signal.aborted) this.fail()
    }
  }

  private fail(error = 'Не удалось воспроизвести MIDI. Попробуйте ещё раз.', change?: Partial<Playback>) {
    this.halt()
    this.instrument?.close()
    this.instrument = undefined
    this.update({ ...change, status: 'error', error })
  }

  private elapsed() {
    if (!this.instrument || this.state.status !== 'playing') return this.state.position
    return (this.instrument.now - this.origin) * this.state.speed
  }

  // Derive the visible stage from the audio clock, not the look-ahead cursor.
  // Pausing or changing speed between timer ticks may cross B as well.
  private progress(elapsed = this.elapsed(), seek?: number) {
    const { loop, duration, duet, clipRange } = this.state
    const end = clipRange?.end ?? duration
    if (!loop) return { position: seek ?? (end ? Math.min(end, elapsed) : elapsed) }
    const length = loop.end - loop.start
    const position = seek ?? loop.start + (Math.max(0, elapsed - loop.start) % length)
    if (!duet || duet.stage === 'play') return { position }
    const stage = elapsed >= loop.end ? 'play' : position >= duet.cue.beats[9] ? 'ready' : 'listen'
    if (stage === duet.stage) return { position }
    return {
      position,
      duet: { ...duet, stage },
      hand: stage === 'play' ? duet.hand : 'both',
    } as const
  }

  private begin(position: number) {
    if (!this.track || !this.instrument) return
    this.halt()
    // Validate A–B against both parts first. A rest in the selected hand
    // still advances the clock, even across a completely silent loop pass.
    const notes = this.section ?? this.track.notes
    const hand = this.state.duet?.hand ?? this.state.hand
    const channels = handChannels(fullEdition(this.url))
    this.activeNotes = hand === 'both' ? notes : notes.filter((n) => n.channel === channels[hand])
    if (hand !== 'both') this.gaps = rests(this.activeNotes, this.track.durationMs, this.state.loop)
    this.request = new AbortController()
    this.startClock(position)
  }

  private startClock(position: number) {
    if (!this.track || !this.instrument) return
    this.origin = this.instrument.now - position / this.state.speed
    this.cursor = 0
    this.gapIndex = 0
    this.pass = 0
    this.update({ position, duration: this.track.durationMs, status: 'loading' })
    this.timer = setInterval(this.schedule, 30)
    this.schedule()
  }

  // Timers only fill the queue. Playback, progress and the hard cutoff all
  // follow the audio clock, independent of how often the UI is rendered.
  private schedule = () => {
    if (!this.track || !this.instrument || !this.request) return
    const { durationMs } = this.track
    const { speed, loop, clipRange } = this.state
    const elapsed = this.elapsed()
    const progress = this.progress(elapsed)
    const { position } = progress
    if (progress.duet) this.update(progress)
    // 'ended' is the signal to advance the listening queue. A standalone
    // scene stops here even when its last note ends with the original track.
    if (clipRange && position >= clipRange.end) return this.stop()
    if (position >= durationMs) {
      this.halt()
      this.update({ status: 'ended', position: durationMs })
      return
    }
    // Queue the next pass before reaching B. Keep measuring from the first
    // pass so slow UI ticks don't stretch the rhythm on every repetition.
    const length = loop ? loop.end - loop.start : durationMs
    const pass = loop ? Math.floor(Math.max(0, elapsed - loop.start) / length) : 0
    const last = loop && position + 150 * speed >= loop.end ? pass + 1 : pass
    if (this.pass < pass) {
      this.cursor = 0
      this.pass = pass
    }
    while (this.pass <= last) {
      const upcoming = this.pass > pass
      const local = upcoming && loop ? loop.start : position
      const horizon = position + 150 * speed - (upcoming ? length : 0)
      if (!this.fill(local, horizon, this.origin + (this.pass * length) / speed, position)) return
      if (this.pass === last) break
      this.cursor = 0
      this.pass++
    }
    if (this.state.status === 'loading' || this.state.position !== position)
      this.update({ status: 'playing', position })
  }

  private fill(local: number, horizon: number, origin: number, position: number) {
    if (!this.track || !this.instrument || !this.request || !this.activeNotes) return false
    const { loop, clipRange, speed } = this.state
    // Prime the accompaniment before the example's cutoff, never queueing
    // even the first attack of the learner's hand on the following pass.
    const model = this.state.duet && this.state.duet.stage !== 'play' && this.pass === 0
    const notes = model && this.section ? this.section : this.activeNotes
    // Clips use the same soft room fade as full tracks, with no second pass.
    const end = loop?.end ?? clipRange?.end ?? this.track.durationMs
    const cutoff = origin + end / speed
    const { signal } = this.request
    const starting = this.state.status === 'loading'
    try {
      const wait = this.instrument.prepare?.(
        notes,
        this.cursor,
        local,
        Math.min(end, starting ? local + 1000 * speed : horizon),
        signal,
      )
      if (wait) {
        clearInterval(this.timer)
        this.instrument.silence()
        this.update({ status: 'loading', position })
        void wait.then(
          () => {
            if (!signal.aborted) this.startClock(position)
          },
          () => {
            if (!signal.aborted) this.fail('Не удалось загрузить звук рояля. Попробуйте ещё раз.')
          },
        )
        return false
      }
    } catch {
      this.fail('Не удалось загрузить звук рояля. Попробуйте ещё раз.')
      return false
    }
    let voices = 0
    while (this.cursor < notes.length) {
      const note = notes[this.cursor]!
      if (note.start > horizon) break
      this.cursor++
      if (note.end <= local || note.end <= note.start || voices >= 96) continue
      try {
        const start = origin + note.start / speed
        const release = Math.min(cutoff, origin + note.end / speed)
        if (loop) this.instrument.strike(note, start, release, cutoff, origin + loop.start / speed)
        else this.instrument.strike(note, start, release, cutoff)
        voices++
      } catch {
        this.fail()
        return false
      }
    }
    return true
  }

  pause = () => {
    if (this.state.status !== 'playing' && this.state.status !== 'loading') return
    const progress = this.progress()
    if (this.state.clipRange && progress.position >= this.state.clipRange.end) return this.stop()
    this.halt()
    this.update({ ...progress, status: 'paused' })
  }

  seek = (ms: number) => {
    if (!this.track || !Number.isFinite(ms)) return
    const { loop, clipRange } = this.state
    if (clipRange && ms >= clipRange.end) return this.stop()
    if (clipRange && !this.section) return
    const position = loop
      ? Math.min(loop.end - 1, Math.max(loop.start, ms))
      : Math.min(this.state.duration, Math.max(clipRange?.start ?? 0, ms))
    const progress = this.progress(this.elapsed(), position)
    if (this.state.status === 'playing' || this.state.status === 'loading') {
      if (progress.duet) this.update(progress)
      this.begin(position)
    } else if (this.state.status === 'paused' || this.state.status === 'ended') {
      // Only a playing track may advance a listening queue.
      this.update({ ...progress, status: 'paused' })
    }
  }

  setSpeed = (value: number) => {
    if (this.state.clipRange || !Number.isFinite(value)) return
    const speed = Math.min(1.5, Math.max(0.5, value))
    if (speed === this.state.speed) return
    const progress = this.progress()
    this.update({ ...progress, speed })
    if (this.state.status === 'playing') this.begin(progress.position)
  }

  setHand = (url: string, hand: Hand) => {
    if (!url || (this.state.clipRange && url === this.url) || !['both', 'left', 'right'].includes(hand))
      return
    if (url !== this.url) {
      if (this.url) this.stop()
      this.url = url
    }
    if (this.state.hand === hand && !this.state.duet) return
    const { position } = this.progress()
    // A manual selection leaves the guided mode but must not overwrite
    // the learner's personal exercise, even if they choose 'both'.
    const loop = this.state.duet && this.state.loop ? { ...this.state.loop, example: true } : this.state.loop
    this.update({ position, hand, duet: undefined, loop })
    // Restart scheduled voices and pending samples. A track still waiting
    // for MIDI or AudioContext.resume() reads the new hand in begin().
    if (this.activeNotes) this.begin(position)
  }

  setVolume = (value: number) => {
    if (!Number.isFinite(value)) return
    const volume = Math.min(1, Math.max(0, value))
    this.instrument?.setVolume(volume)
    this.update({ volume })
  }

  private clearSection(hand: Hand = this.state.duet ? 'both' : this.state.hand, position = 0) {
    this.section = undefined
    const speed = this.normalSpeed ?? this.state.speed
    this.normalSpeed = undefined
    return {
      loop: undefined,
      clipRange: undefined,
      duet: undefined,
      speed,
      position,
      duration: this.track?.durationMs ?? 0,
      hand,
    }
  }

  endPractice = () => {
    if (!this.state.loop) return
    const { position } = this.progress()
    this.halt()
    this.update({ ...this.clearSection(), status: 'paused', error: '', position })
  }

  stop = () => {
    this.halt()
    this.url = undefined
    this.track = undefined
    this.update({ ...initial, ...this.clearSection('both'), volume: this.state.volume })
  }

  dispose = () => {
    this.stop()
    this.instrument?.close()
    this.instrument = undefined
  }
}
