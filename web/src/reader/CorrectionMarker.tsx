import { Flag, Play } from 'lucide-react'
import type { Playback } from '../Playback'
import { problems, positionLabel } from '../corrections/shared'
import type { Schema, Score } from '../shared'

export function CorrectionMarker({
  issue,
  score,
  p,
}: {
  issue: Schema['Correction']
  score: Score
  p: Playback
}) {
  if (score.id !== issue.scoreId || !score.owned) return null
  const { positionMs, page, hand, bar } = issue
  return (
    <aside className="correction-marker" aria-label="Место замечания">
      <div>
        <strong>
          <Flag size={15} />
          {problems[issue.kind]}
        </strong>
        <span>
          Стр. {page}
          {bar && ' · Такт ' + bar}
          {hand && (hand === 'left' ? ' · Левая рука' : ' · Правая рука')}
        </span>
      </div>
      {positionMs !== undefined && (
        <button type="button" className="link" onClick={() => p.startAt(score, positionMs)}>
          <Play size={15} fill="currentColor" /> Слушать с {positionLabel(positionMs)}
        </button>
      )}
    </aside>
  )
}
