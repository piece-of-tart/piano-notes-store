import { demoId } from '../collections'
import type { Score } from '../shared'
import classicalTurns from './classicalTurns.json'
import pageStarts from './pageStarts.json'

type Edition = Pick<Score, 'id' | 'pages'>
type Turn = [time: number, page: number]
const readings = new Map<string, { pages: number; turns: Turn[] }>()

function add(number: number, turns: Turn[]) {
  const pages = Math.max(...turns.map(([, page]) => page))
  readings.set(demoId(number), { pages, turns })
}

// Follow performance order. A printed repeat can turn the page backwards.
// These timings use the unscaled MIDI clock, including changes in tempo.
for (const { number, turns } of classicalTurns) {
  add(
    number,
    turns.map(([time, page]) => [time, page]),
  )
}

// Breaks authored in internal/media/arrangements/arrange.py.
add(103, [
  [0, 1],
  [62500, 2],
  [115833, 3],
  [163833, 4],
])
add(105, [
  [0, 1],
  [37500, 2],
])

// The original scores use the first attack after PerformDemo's timing changes.
for (const { number, startMs } of pageStarts)
  add(number, [
    [0, 1],
    [startMs, 2],
  ])

function reading(score: Edition) {
  const r = readings.get(score.id)
  return r?.pages === score.pages ? r.turns : undefined
}

export function pageAt(score: Edition, position: number) {
  const turns = reading(score)
  if (!turns) return
  const next = turns.findIndex(([time]) => time > position)
  return turns[next < 0 ? turns.length - 1 : Math.max(0, next - 1)][1]
}

// A manual page selection starts at the top of the printed page, even if a
// later repeat returns halfway down that same page.
export function entriesOnPage(score: Edition, page: number) {
  return (
    reading(score)
      ?.filter(([, printed]) => printed === page)
      .map(([time]) => time) ?? []
  )
}
