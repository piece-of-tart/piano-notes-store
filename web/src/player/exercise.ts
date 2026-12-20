import type { Score } from '../shared'
import { handForEdition, speeds, validSegment, type Practice, type Segment } from './practice'

type Edition = Pick<Score, 'id' | 'durationMs'>
type LessonEdition = Edition & Pick<Score, 'owned' | 'price' | 'state'>

export function sharedStep(
  score: Edition,
  value: Segment & { speed: number; hand?: unknown },
): Practice | null {
  if (
    typeof score?.id !== 'string' ||
    !/^[a-zA-Z0-9-]{1,128}$/.test(score.id) ||
    !Number.isSafeInteger(score.durationMs) ||
    score.durationMs > 900_000 ||
    !value ||
    !validSegment(value, score.durationMs) ||
    !speeds.includes(value.speed)
  )
    return null
  const { start, end, speed } = value
  const hand = handForEdition(score.id, value.hand) ?? 'both'
  if (value.hand !== undefined && hand !== value.hand) return null
  return { start, end, speed, hand, example: 'shared' }
}

function stepText({ start, end, speed, hand }: Practice) {
  return [start, end, speed * 100, hand].join('.')
}

function shareUrl(origin: string, score: Edition, hash: string): string {
  if (typeof origin !== 'string') return ''
  try {
    const url = new URL(origin)
    if (!['https:', 'http:'].includes(url.protocol) || url.href !== url.origin + '/') return ''
    // Whitelist the public fields. Local notes, dates and account IDs stay private.
    url.searchParams.set('score', score.id)
    url.hash = hash
    return url.href
  } catch {
    return ''
  }
}

export function exerciseUrl(origin: string, score: Edition, value: Practice): string {
  const step = sharedStep(score, value)
  return step ? shareUrl(origin, score, `exercise=1.${score.id}.${stepText(step)}`) : ''
}

function readStep(score: Edition, text: string) {
  const fields = /^(0|[1-9]\d{0,5})\.([1-9]\d{0,5})\.([1-9]\d{1,2})\.(left|right|both)$/.exec(text)
  if (!fields) return null
  return sharedStep(score, {
    start: Number(fields[1]),
    end: Number(fields[2]),
    speed: Number(fields[3]) / 100,
    hand: fields[4],
  })
}

// Use the original MIDI clock in integer milliseconds. The repeated edition ID
// prevents a leftover fragment from being applied to a different arrangement.
export function parseExercise(hash: string, score: Edition): Practice | null | undefined {
  if (typeof hash !== 'string' || (hash !== '#exercise' && !hash.startsWith('#exercise='))) return undefined
  const prefix = '#exercise=1.' + score?.id + '.'
  return hash.startsWith(prefix) ? readStep(score, hash.slice(prefix.length)) : null
}

export function canShareLesson(score: LessonEdition) {
  return score?.state === 'published' && score.price === 0 && score.owned === true
}

export function lessonUrl(origin: string, score: LessonEdition, steps: Practice[]): string {
  if (!canShareLesson(score) || !Array.isArray(steps) || steps.length < 2 || steps.length > 3) return ''
  const parts = new Set<string>()
  for (const step of steps) {
    const checked = sharedStep(score, step)
    if (!checked) return ''
    parts.add(stepText(checked))
  }
  if (parts.size !== steps.length) return ''
  return shareUrl(origin, score, `lesson=1.${score.id}.${[...parts].join('~')}`)
}

// Accept the complete plan or none of it. A bad second step must never
// silently shorten the assignment or fall back to another edition.
export function parseLesson(hash: string, score: LessonEdition): Practice[] | null | undefined {
  if (typeof hash !== 'string' || (hash !== '#lesson' && !hash.startsWith('#lesson='))) return undefined
  if (!canShareLesson(score) || hash.length > 256) return null
  const prefix = '#lesson=1.' + score.id + '.'
  if (!hash.startsWith(prefix)) return null
  const parts = hash.slice(prefix.length).split('~')
  if (parts.length < 2 || parts.length > 3 || new Set(parts).size !== parts.length) return null
  const steps = parts.map((text) => readStep(score, text))
  return steps.every((step) => step !== null) ? steps : null
}
