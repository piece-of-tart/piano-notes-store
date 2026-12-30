import { demoId } from '../collections'
import czerny from '../czerny.json' with { type: 'json' }
import duets from './duets.json' with { type: 'json' }
import type { Note } from './track'

export { czerny }

export interface Segment {
  start: number
  end: number
}

export type Hand = 'both' | 'left' | 'right'
export type DuetCue = Segment & { first: number; label: string; speed: number; beats: number[] }
export type Duet = { hand: Exclude<Hand, 'both'>; stage: 'listen' | 'ready' | 'play'; cue: DuetCue }
export type Practice = Segment & { speed: number; hand?: Hand; example?: boolean | 'shared' | 'duet' }
export const speeds = [0.5, 0.75, 1, 1.25, 1.5]
export const shortest = 1000
export const practiceChanged = 'pianoforma:practice'

// Map each reviewed edition to its upper and lower voice. MIDI channel 1
// is the left hand in most exports but the right hand in the inventions.
const standardChannels = { right: 0, left: 1 }
const verified = new Map(
  [
    16,
    19,
    29,
    34,
    44,
    53,
    66,
    77,
    90,
    101,
    102,
    103,
    104,
    105,
    ...duets.map((d) => d.number),
    120,
    122,
    125,
    126,
    127,
    128,
    129,
    130,
    ...czerny.map((s) => s.number),
    ...Array.from({ length: 14 }, (_, i) => 149 + i), // Aylesford, up/down staves
    176, // BWV 928 uses channels 0 and 1, unlike the other notebook editions.
    179, // Haydn Hob. XVI:27, first movement
    182, // Haydn Hob. XVI:28, finale
    183,
    184,
    193,
    194,
    195,
    196,
    197,
    198, // Czerny, Op. 840 Nos. 5–10
    199,
    200, // Chopin, Op. 10 No. 9 and Op. 25 No. 2
    207, // Beethoven, Op. 90 II
    213, // Bach, BWV 855, fugue
    216, // Bach, BWV 861, prelude
    223, // Beethoven, Op. 10 No. 1 I
    231, // Aylesford, HWV 584
    234, // Clementi, Op. 36 No. 1
    235, // Brahms, Op. 39 No. 10
  ].map((n) => [demoId(n), standardChannels]),
)
for (const n of [
  93, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 177, 178, 187, 188, 201, 202, 204, 214,
  222,
]) {
  verified.set(demoId(n), { right: 1, left: 2 })
}
export const supportsHands = (edition: string) => verified.has(edition)
export const handChannels = (edition: string) => verified.get(edition) ?? standardChannels

// Handel's Prelude, bar 3. Both stems share the same A, recorded only once.
// Include it in either solo part without doubling it in the full performance.
const handelPrelude = demoId(154)
export function notesForHand(edition: string, notes: Note[], hand: Hand) {
  if (hand === 'both') return notes
  const channel = handChannels(edition)[hand]
  const unison = edition === handelPrelude && hand === 'left'
  return notes.filter((n) => n.channel === channel || (unison && n.start === 5769 && n.key === 57))
}

// Four bars of 3/4 at a fixed MIDI tempo. Compute each boundary from
// the start of the recording, rounding only once (as in parseMIDI).
export const duetCues = new Map<string, DuetCue[]>(
  duets.map(({ number, bpm, speed, firstBars }) => {
    const micros = Math.round(60_000_000 / bpm)
    const at = (beat: number) => Math.round((beat * micros) / 1000)
    return [
      demoId(number),
      firstBars.map((first) => {
        const offset = (first - 1) * 3
        const beats = Array.from({ length: 12 }, (_, i) => at(offset + i))
        return {
          first,
          label: first + '–' + (first + 3),
          speed,
          beats,
          start: beats[0],
          end: at(offset + 12),
        }
      }),
    ]
  }),
)

export function duetCue(edition: string, segment: Segment) {
  return duetCues.get(edition)?.find((c) => c.start === segment.start && c.end === segment.end)
}

// The hand belongs to the player, so 'left' lets the learner play the melody.
export function duetExample(edition: string, hand: Duet['hand'] = 'left', speed?: number, first = 1) {
  const phrase = duetCues.get(edition)?.find((c) => c.first === first)
  if (!phrase || (hand !== 'left' && hand !== 'right')) return
  const tempo = speed ?? phrase.speed
  if (!speeds.includes(tempo)) return
  return { start: phrase.start, end: phrase.end, speed: tempo, example: 'duet', hand } as const
}

export function handForEdition(edition: string, value: unknown): Hand | undefined {
  if (!supportsHands(edition)) return
  return value === 'left' || value === 'right' ? value : 'both'
}

function storedHand(key: string, value: unknown) {
  return handForEdition(key.slice(key.lastIndexOf('.') + 1), value)
}

export function practiceKey(userId: string, edition: string) {
  return 'pianoforma.practice.' + userId + '.' + edition
}

export function writePractice(key: string, value?: Practice) {
  if (value?.example) return
  if (value) {
    const { start, end, speed } = value
    const hand = storedHand(key, value.hand)
    localStorage.setItem(key, JSON.stringify({ start, end, speed, hand, updatedAt: Date.now() }))
  } else localStorage.removeItem(key)
  // The native storage event only reaches other tabs.
  window.dispatchEvent(new Event(practiceChanged))
}

export function validSegment(segment: Segment, duration: number) {
  const { start, end } = segment
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    end <= duration &&
    end - start >= shortest
  )
}

export function readPractice(
  key: string,
  duration: number,
  snapshot?: string | null,
): (Practice & { updatedAt?: number }) | undefined {
  try {
    const saved = JSON.parse((snapshot === undefined ? localStorage.getItem(key) : snapshot) ?? 'null')
    if (saved && !saved.example && validSegment(saved, duration) && speeds.includes(saved.speed)) {
      return {
        start: saved.start,
        end: saved.end,
        speed: saved.speed,
        hand: storedHand(key, saved.hand),
        updatedAt: Number.isSafeInteger(saved.updatedAt) ? saved.updatedAt : undefined,
      }
    }
  } catch {
    // The local bookmark is optional, including in private browsing.
  }
}
