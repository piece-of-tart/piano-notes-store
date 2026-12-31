import { useEffect, useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { Actions } from '../app/actions'
import { PlayButton } from '../Playback'
import { currentKeys, keyCode, spanLabel } from '../instrument/keyboard'
import { api, clock, Cover, levels, type Schema, type Score } from '../shared'
import { nextPieces } from './nextPiece'
import './nextPiece.css'

type Props = { source: Score; excluded: string[]; actions: Actions; go: (path: string) => void }

export function NextPiece({ source, excluded, actions, go }: Props) {
  const keys = currentKeys()
  const account = actions.p.userId ?? 'guest'
  const filters = 'maxPrice=0&level=' + source.level + '&keys=' + keyCode(keys) + '&complete=true'
  const path = '/scores?' + filters + '&limit=100'
  const [results, setResults] = useState<{ path: string; account: string; items: Score[] }>()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void api<Schema['Catalog']>(path, { signal, headers: { 'X-Piano-Account': account } })
      .then(({ items }) => {
        if (!signal.aborted) setResults({ path, account, items })
      })
      .catch(() => {
        // Suggestions are optional. Practice stays available without the catalog.
      })
    return () => controller.abort()
  }, [path, account])

  const { low, high } = keys
  const items = results?.path === path && results.account === account ? results.items : undefined
  const choices = useMemo(
    () => (items ? nextPieces(source, items, excluded, { low, high }) : []),
    [source, items, excluded, low, high],
  )
  if (!choices.length) return null
  const short = '/?' + filters + '&maxPages=1&maxDuration=60'
  const hasShort = items?.some(
    (s) => !s.excerpt && s.pages === 1 && s.durationMs <= 60000 && !excluded.includes(s.id),
  )
  return (
    <section className="next-piece" aria-label="Что сыграть дальше">
      <h2>Что сыграть дальше</h2>
      <p>
        После {source.excerpt && 'фрагмента '}«{source.title}» · {levels[source.level]} уровень ·{' '}
        {spanLabel(keys)} · Бесплатно
      </p>
      <div className="next-piece-grid">
        {choices.map(({ score, reason }) => (
          <article key={score.id} data-playing={actions.p.current(score) && actions.p.playing}>
            <div className="cover">
              <Cover n={score.cover} />
              <PlayButton s={score} p={actions.p} />
              <span className="duration">{clock(score.durationMs)}</span>
            </div>
            <div>
              <small>{reason}</small>
              <h3>
                <button type="button" onClick={() => actions.open(score)}>
                  {score.title}
                </button>
              </h3>
              <p>{score.composer}</p>
            </div>
          </article>
        ))}
      </div>
      {hasShort && (
        <a
          className="link"
          href={short}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
            event.preventDefault()
            go(short)
          }}
        >
          Пьесы до минуты на одной странице <ArrowRight size={17} />
        </a>
      )}
    </section>
  )
}
