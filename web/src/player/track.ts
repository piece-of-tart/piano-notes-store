import type { Segment } from './practice'

export interface Note {
  channel: number
  key: number
  velocity: number
  start: number
  end: number
}

export interface Track {
  durationMs: number
  notes: Note[]
}

// Notes are ordered by onset, but chords and the pedal can keep a part
// sounding past several shorter notes. Merge their spans before finding rests.
export function rests(notes: Note[], duration: number, loop?: Segment) {
  const { start, end } = loop ?? { start: 0, end: duration }
  const gaps: (Segment & { length: number })[] = []
  let until = start
  for (const note of notes) {
    if (note.end <= note.start) continue
    if (note.start > until) gaps.push({ start: until, end: note.start, length: note.start - until })
    until = Math.max(until, note.end)
  }
  if (until < end) gaps.push({ start: until, end, length: end - until })
  const first = gaps[0]
  const last = gaps.at(-1)
  if (loop && first?.start === start && last?.end === end) {
    // The rest across B → A is uninterrupted. A whole silent pass repeats forever.
    first.length = last.length = first === last ? Infinity : first.length + last.length
  }
  return gaps
}

function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error('Invalid MIDI event')
  }
  return value
}

// Resolve sustain once per channel. A seek then needs only those intervals
// containing the new position, even when the key was released before the seek.
export function parseTrack(input: unknown): Track {
  if (
    !input ||
    typeof input !== 'object' ||
    !('durationMs' in input) ||
    !('events' in input) ||
    !Array.isArray(input.events)
  ) {
    throw new Error('Invalid MIDI track')
  }
  const durationMs = integer(input.durationMs, 1, 900_000)
  const notes: Note[] = []
  const channels = Array.from({ length: 16 }, () => ({
    pedal: false,
    pressed: new Map<number, { note: Note; count: number }>(),
    ringing: new Map<number, Note>(),
  }))
  let time = 0
  for (const event of input.events) {
    time = integer(event.atMs, time, durationMs)
    const channelId = integer(event.channel, 0, 15)
    const channel = channels[channelId]!
    const { pressed, ringing } = channel
    if (event.type === 'sustain') {
      channel.pedal = integer(event.value ?? 0, 0, 127) >= 64
      if (!channel.pedal) {
        for (const note of ringing.values()) note.end = time
        ringing.clear()
      }
      continue
    }

    const key = integer(event.note, 0, 127)
    if (event.type === 'noteOn' && event.velocity !== 0) {
      // Tracks sharing one MIDI channel can overlap on the same pitch.
      // Retrigger the string but wait for all matching key releases.
      const held = pressed.get(key)
      const previous = held?.note ?? ringing.get(key)
      if (previous) previous.end = time
      ringing.delete(key)
      const note = {
        channel: channelId,
        key,
        velocity: integer(event.velocity, 1, 127),
        start: time,
        end: durationMs,
      }
      pressed.set(key, { note, count: (held?.count ?? 0) + 1 })
      notes.push(note)
    } else if (event.type === 'noteOff' || event.type === 'noteOn') {
      const held = pressed.get(key)
      if (!held || --held.count > 0) continue
      pressed.delete(key)
      if (channel.pedal) ringing.set(key, held.note)
      else held.note.end = time
    } else {
      throw new Error('Unsupported MIDI event')
    }
  }
  if (!notes.some((note) => note.end > note.start)) throw new Error('Empty MIDI track')
  return { durationMs, notes }
}
