import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import catalog from '../../seed/editions/scores/catalog.json'
import { demoId } from './collections'
import { guideData } from './app/content'
const cues = guideData.lessonCues
import { usePlayback } from './Playback'
import { ScoreGuide } from './ScoreGuide'
import type { Score } from './shared'

function Guide({ score, account }: { score: Score; account?: string }) {
  const p = usePlayback(account)
  return <ScoreGuide s={score} p={p} />
}

function render(score: Score, account?: string) {
  return renderToStaticMarkup(<Guide score={score} account={account} />)
}

it('offers two lesson loops only for the exact twelve accessible paid performances', () => {
  expect(cues).toHaveLength(catalog.length)
  for (const { number, durationMs } of cues) {
    const score: Score = {
      ...catalog[number - 1],
      id: demoId(number),
      workId: String(number),
      state: 'published',
      arranger: '',
      price: 10000,
      genres: [],
      cover: number,
      pages: 2,
      level: 1,
      reason: '',
      history: null,
      durationMs,
      previewMs: Math.floor(durationMs / 4),
      owned: true,
    }
    const guest = render({ ...score, owned: false })
    expect(guest).toContain('Такты 1–4')
    expect(guest).toContain('Такты 17–20')
    expect(guest).not.toContain('<button')
    expect(render({ ...score, owned: false }, 'other')).not.toContain('<button')
    expect(render(score)).not.toContain('<button')
    expect(render(score, 'buyer').match(/<button/g)).toHaveLength(2)
    expect(render({ ...score, state: 'unlisted' }, 'buyer').match(/<button/g)).toHaveLength(2)
    for (const changed of [
      { id: 'later-edition' },
      { title: 'Другая пьеса' },
      { durationMs: durationMs + 1 },
    ]) {
      expect(render({ ...score, ...changed }, 'buyer')).not.toContain('Разбор пьесы')
    }
  }
})
