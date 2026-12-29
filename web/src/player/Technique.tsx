import { ArrowUpRight, Piano } from 'lucide-react'
import { demoId } from '../collections'
import type { Keys } from '../instrument/keyboard'
import { exerciseUrl } from './exercise'
import pairs from './techniques.json'
import type { Score } from '../shared'
import './technique.css'

// The exercise always belongs to a public edition. The teaching note is
// meaningful only when opened from its paired score in this browser tab.
export type Technique = {
  source: string
  durationMs: number
  title: string
  tip: string
  bars: string
  keyboard: Keys
  hash: string
}
const sources = new Map<number, [string, number]>([
  [103, ['Григ · В пещере горного короля', 191106]],
  [108, ['Моцарт · Менуэт KV 2', 72000]],
  [123, ['Менуэт BWV Anh. 113', 48000]],
  [124, ['Менуэт BWV Anh. 116', 57600]],
])

export default function TechniqueButton({
  score,
  open,
}: {
  score: Score
  open: (technique: Technique) => void
}) {
  const cue = pairs.find((p) => demoId(p.number) === score.id)
  if (!cue || score.state !== 'published' || score.owned || score.price === 0) return null
  const reference = sources.get(cue.source)
  if (!reference) return null
  const [name, durationMs] = reference
  const source = demoId(cue.source)
  const bars = cue.from + '–' + cue.to
  const url = exerciseUrl(location.origin, { id: source, durationMs }, { ...cue, hand: 'both' })
  if (!url) return null
  return (
    <button
      type="button"
      className="try-technique"
      onClick={() =>
        open({
          source,
          durationMs,
          title: score.title,
          bars,
          keyboard: cue.keyboard,
          tip: cue.tip,
          hash: new URL(url).hash,
        })
      }
    >
      <Piano aria-hidden />
      <span>
        Попробовать приём бесплатно
        <small>
          {name} · такты {bars}
        </small>
      </span>
      <ArrowUpRight aria-hidden size={17} />
    </button>
  )
}
