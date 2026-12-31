import { ListMusic } from 'lucide-react'
import { demoId } from '../collections'
import { lessonUrl } from '../player/exercise'
import type { Playback } from '../Playback'
import type { Score } from '../shared'
import { guideData } from '../app/content'
import { Link, type Go } from './JournalShelf'
import './prelude.css'

const preludes = guideData.prelude
const tones = ['Соль', 'Фа♯', 'Фа', 'Ми']

export function BassGuide({ items, p }: { items: Score[]; p: Playback }) {
  const cue = preludes.find(({ number, durationMs }) =>
    items.some((s) => s.id === demoId(number) && s.durationMs === durationMs && p.currentClip(s)),
  )
  const bar =
    p.status === 'playing' && cue
      ? cue.starts.findIndex((ms, i, a) => p.position >= ms && p.position < a[i + 1])
      : -1
  return (
    <ol className="bass-path" aria-label="Нижний голос по тактам">
      {tones.map((tone, i) => (
        <li key={tone} aria-current={bar === i ? 'step' : undefined}>
          <small>Такт {i + 1}</small>
          <span aria-hidden="true" />
          <strong>{tone}</strong>
        </li>
      ))}
    </ol>
  )
}

export function PreludeLesson({ items, go }: { items: Score[]; go: Go }) {
  const cue = preludes.find((e) => e.number === 128)
  if (!cue) return null
  const score = items.find((s) => s.id === demoId(cue.number) && s.durationMs === cue.durationMs)
  if (!score) return null
  const opening = { start: cue.starts[0], end: cue.starts[4] }
  const link = lessonUrl(location.origin, score, [
    { ...opening, hand: 'left', speed: 0.75 },
    { ...opening, hand: 'right', speed: 0.75 },
    { ...opening, hand: 'both', speed: 1 },
  ])
  if (!link) return null
  const { search, hash } = new URL(link)
  return (
    <section className="prelude-lesson">
      <h2>За роялем</h2>
      <p>
        Откройте первые четыре такта в учебной версии. Сначала спойте мелодию под бас, затем сыграйте бас под
        мелодию. На третьем шаге послушайте обе партии вместе в полном темпе.
      </p>
      <Link path={'/journal/chopin' + search + hash} go={go} className="primary">
        <ListMusic size={18} aria-hidden />
        Открыть план из трёх шагов
      </Link>
    </section>
  )
}
