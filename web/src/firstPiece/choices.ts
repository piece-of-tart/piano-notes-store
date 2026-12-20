import { guideData } from '../app/content'
import { demoId } from '../collections'
import { mismatch, type Keys } from '../instrument/keyboard'
import { duetExample } from '../player/practice'
import type { Score } from '../shared'

// Each suggestion refers to the opening four bars of one verified duet.
export const goals = guideData.firstPieces.map(({ number, ...choice }) => ({ ...choice, id: demoId(number) }))

export function firstPieces(scores: Score[], keys: Keys) {
  const available = goals.flatMap((goal) => {
    const score = scores.find((s) => s.id === goal.id)
    const duet = duetExample(goal.id)
    if (
      !score ||
      score.state !== 'published' ||
      !score.owned ||
      score.price !== 0 ||
      score.excerpt ||
      score.level !== 1 ||
      score.pages !== 1 ||
      score.title !== goal.title ||
      !score.keyboard ||
      !duet ||
      score.durationMs < duet.end
    )
      return []
    return [{ ...goal, score, fits: !mismatch(score.keyboard, keys) }]
  })
  return { available, choices: available.filter((choice) => choice.fits) }
}
