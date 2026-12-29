import type { Playback } from '../Playback'
import { mediaUrl, type Score } from '../shared'
import { supportsHands, type Hand } from './practice'

const labels: Record<Hand, string> = { left: 'Левая', both: 'Обе руки', right: 'Правая' }

export function Hands({ score, p }: { score: Score; p: Playback }) {
  if (!score.owned || !supportsHands(score.id)) return null
  return (
    <div className="hands" role="group" aria-label="Какую партию слушать">
      {(['left', 'both', 'right'] as const).map((part) => (
        <button
          key={part}
          type="button"
          aria-pressed={p.hand === part}
          onClick={() => {
            if (p.clipRange) p.stop()
            p.setHand(mediaUrl(score, 'full.json'), part)
          }}
        >
          {labels[part]}
        </button>
      ))}
    </div>
  )
}
