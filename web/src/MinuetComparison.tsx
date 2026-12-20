import { useEffect } from 'react'
import { BookOpen, LoaderCircle, Play, Square } from 'lucide-react'
import { classics, guideData } from './app/content'
import type { Actions } from './app/actions'
import { demoId } from './collections'
import type { Score } from './shared'
import './minuetComparison.css'

// These are separate works, not levels or different recordings of one score.
// Stop at the next bar or, for the Beethoven, just before its pickup.
const groups = guideData.minuets.map((items) =>
  items.map(({ number, ...item }) => {
    const edition = classics.find((e) => e.number === number)
    return { ...item, id: demoId(number), title: edition?.title, composer: edition?.composer }
  }),
)
const ids = new Set(groups.flat().map((entry) => entry.id))

export function matchMinuets(items?: Score[]) {
  if (!items || items.length < 2) return
  const byID = new Map(items.map((s) => [s.id, s]))
  const group = groups.find((list) => items.every((s) => list.some((e) => e.id === s.id)))
  if (!group || byID.size !== items.length) return
  const samples = group
    .filter((entry) => byID.has(entry.id))
    .map((entry) => ({ ...entry, score: byID.get(entry.id)! }))
  if (
    samples.every(
      ({ score: s, title, composer, durationMs }) =>
        s.state === 'published' &&
        s.price === 0 &&
        s.owned &&
        !s.excerpt &&
        s.title === title &&
        s.composer === composer &&
        s.durationMs === durationMs,
    )
  )
    return samples
  return undefined
}

export function MinuetComparison({ items, actions }: { items?: Score[]; actions: Actions }) {
  const samples = matchMinuets(items)
  const { p } = actions
  const active =
    p.clipRange && !p.clipRange.audition && p.track && ids.has(p.track.id) ? p.track.id : undefined
  const lostSelection = active && !samples?.some((entry) => entry.id === active)
  const { stop } = p
  useEffect(() => {
    if (lostSelection) stop()
  }, [lostSelection, stop])
  if (!samples) return null
  return (
    <section className="minuet-comparison" aria-label="Сравнить менуэты на слух">
      <div>
        <h3>Какой менуэт вы ищете?</h3>
        <p>Послушайте начало каждой пьесы.</p>
      </div>
      {samples.map(({ score, id, label, end, bars }) => {
        const playing = active === id && p.playing
        const Icon = !playing ? Play : p.status === 'loading' ? LoaderCircle : Square
        return (
          <div className="minuet-sample" key={id} data-active={playing}>
            <button
              type="button"
              onClick={() => (playing ? p.stop() : p.clip(score, 0, end))}
              aria-label={(playing ? 'Остановить' : 'Послушать') + ' начало — ' + label}
            >
              <Icon size={16} aria-hidden="true" fill="currentColor" />
              <span>
                {label}
                <small>
                  {id === demoId(87) || id === demoId(157)
                    ? 'С затакта · ' + Math.round(end / 1000) + ' с'
                    : 'Такты 1–' + bars}
                </small>
              </span>
            </button>
            <button
              type="button"
              aria-label={'Открыть ноты — ' + label}
              title="Открыть ноты"
              onClick={() => actions.open(score)}
            >
              <BookOpen size={18} />
            </button>
          </div>
        )
      })}
      {active && p.error && (
        <p className="error" role="alert">
          {p.error}
        </p>
      )}
    </section>
  )
}
