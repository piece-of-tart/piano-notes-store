import { recording } from './keys'
import type { Note } from './track'

type Sample = { buffer: AudioBuffer; trim: number; complete: boolean }
const maxBytes = 72 * 1024 * 1024
const bytes = (sample: Sample) => sample.buffer.length * sample.buffer.numberOfChannels * 4

// The spaced microphones can nearly cancel on a mono speaker (notably C5).
// Use a single polarity and gain adjustment per recording, never a moving
// correction. A small amount of crossfeed keeps the melody centred.
export function calibrate(buffer: AudioBuffer) {
  const left = buffer.getChannelData(0)
  const right = buffer.getChannelData(1)
  const frames = Math.min(buffer.length, Math.round(buffer.sampleRate * 0.25))
  let a = 0,
    b = 0,
    cross = 0
  for (let i = 0; i < frames; i++) {
    a += left[i] ** 2
    b += right[i] ** 2
    cross += left[i] * right[i]
  }
  if (!(Math.min(a, b) > frames * 1e-8)) throw new Error('Empty piano recording')
  const balance = (b / a) ** 0.14
  const sign = cross < -0.15 * Math.sqrt(a * b) ? -1 : 1
  let energy = 0
  for (let i = 0; i < buffer.length; i++) {
    const l = left[i] * balance
    const r = (right[i] * sign) / balance
    left[i] = 0.85 * l + 0.15 * r
    right[i] = 0.85 * r + 0.15 * l
    if (i < frames) energy += (left[i] ** 2 + right[i] ** 2) / 2
  }
  // Match attack energy across velocity layers. The voice applies the
  // continuous velocity curve after this, without compressing the decay.
  const rms = Math.sqrt(energy / frames)
  return Math.min(4, 0.1 / rms)
}

export class SampleBank {
  private cache = new Map<string, Sample>()
  private size = 0
  private pending = new Map<string, Promise<void>>()
  private failed = new Set<string>()
  private signal?: AbortSignal
  private lengths = new Map<string, number>()

  constructor(private readonly context: AudioContext) {}

  private plan(notes: Note[], signal: AbortSignal) {
    this.signal = signal
    this.pending.clear()
    this.failed.clear()
    this.lengths.clear()
    // Decode without shortening a held note, even at 0.5x with pedal and
    // release. Most of a 25-second raw bass sample is unused in short pieces.
    for (const note of notes) {
      const { path, rate } = recording(note.key, note.velocity)
      const length = Math.ceil(((note.end - note.start) * 0.002 + 1.5) * rate)
      this.lengths.set(path, Math.max(this.lengths.get(path) ?? 4, length))
    }
    for (const [path, sample] of this.cache) {
      if (!sample.complete && sample.buffer.duration < (this.lengths.get(path) ?? 0)) this.evict(path, sample)
    }
  }

  private evict(path: string, sample: Sample) {
    this.cache.delete(path)
    this.size -= bytes(sample)
  }

  private async load(path: string, signal: AbortSignal) {
    const response = await fetch(path, { signal })
    if (!response.ok) throw new Error('Piano unavailable')
    const decoded = await this.context.decodeAudioData(await response.arrayBuffer())
    signal.throwIfAborted()
    const frames = Math.ceil(this.lengths.get(path)! * decoded.sampleRate)
    let buffer = decoded
    if (frames < decoded.length) {
      buffer = this.context.createBuffer(2, frames, decoded.sampleRate)
      for (let ch = 0; ch < 2; ch++) {
        buffer.copyToChannel(decoded.getChannelData(ch).subarray(0, frames), ch)
      }
    }
    const sample = { buffer, trim: calibrate(buffer), complete: buffer === decoded }
    this.cache.set(path, sample)
    this.size += bytes(sample)
  }

  // Fetch ahead, but only stall the clock for notes about to enter the
  // scheduler. A late response can never restart a stopped or replaced track.
  prepare(notes: Note[], cursor: number, position: number, horizon: number, signal: AbortSignal) {
    if (this.signal !== signal) this.plan(notes, signal)
    const pinned = new Set<string>()
    let blocked = false
    let count = 0
    for (let i = cursor; i < notes.length; i++) {
      const note = notes[i]
      if (note.start > position + 5000) break
      if (note.end <= Math.max(position, note.start)) continue
      if (++count > 96) break
      const { path } = recording(note.key, note.velocity)
      if (pinned.has(path)) continue
      const urgent = note.start <= horizon
      if (urgent || pinned.size < 8) pinned.add(path)
      else break
      if (this.cache.has(path)) continue
      if (this.failed.has(path)) {
        if (urgent) throw new Error('Piano unavailable')
        continue
      }
      blocked ||= urgent
      if (this.pending.size >= 4 || this.pending.has(path)) continue
      const task = this.load(path, signal)
        .catch(() => {
          if (!signal.aborted) this.failed.add(path)
        })
        .finally(() => {
          if (!signal.aborted) this.pending.delete(path)
        })
      this.pending.set(path, task)
    }

    // Only the imminent working set may temporarily exceed the cache budget.
    for (const [path, sample] of this.cache) {
      if (this.size <= maxBytes) break
      if (!pinned.has(path)) this.evict(path, sample)
    }
    if (blocked) return Promise.race(this.pending.values())
    return undefined
  }

  get(note: Note) {
    const { path, rate } = recording(note.key, note.velocity)
    const sample = this.cache.get(path)
    if (!sample) throw new Error('Piano not ready')
    this.cache.delete(path)
    this.cache.set(path, sample)
    return { ...sample, rate }
  }
}
