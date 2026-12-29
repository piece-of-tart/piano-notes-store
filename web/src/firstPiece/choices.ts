import { demoId } from '../collections'
import { mismatch, type Keys } from '../instrument/keyboard'
import { duetExample } from '../player/practice'
import type { Score } from '../shared'

// Each suggestion refers to the opening four bars of one verified duet.
export const goals = [
  {
    id: demoId(106),
    title: 'Менуэт соль мажор, BWV Anh. 114',
    goal: 'Играть правой под бас',
    tip: 'В нотах нажмите «Сыграть правой под бас». Послушайте четыре такта. На повторе рояль оставит мелодию вам.',
  },
  {
    id: demoId(108),
    title: 'Менуэт фа мажор, KV 2',
    goal: 'Считать до трёх',
    tip: 'Начните с левой руки. В первых трёх тактах держите нижнюю ноту на «раз, два» и меняйте её на «три».',
  },
  {
    id: demoId(107),
    title: 'Менуэт соль минор, BWV Anh. 115',
    goal: 'Передавать ритм из руки в руку',
    tip: 'В третьем такте короткие ноты играет правая рука, а в четвёртом их подхватывает левая. Сохраните ровный счёт.',
  },
]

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
