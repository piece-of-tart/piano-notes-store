import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Piano } from 'lucide-react'
import type { Actions } from '../app/actions'
import { PlayButton } from '../Playback'
import { currentKeys, spanLabel, type Keys } from '../instrument/keyboard'
import { api, clock, Cover, type Schema, type Score } from '../shared'
import { firstPieces, goals } from './choices'
import './firstPiece.css'

type Props = {
  actions: Actions
  instrument?: Keys
  pickKeys: () => void
}

const query = new URLSearchParams({
  ids: goals.map((entry) => entry.id).join(','),
  maxPrice: '0',
  complete: 'true',
  level: '1',
})

export function FirstPiece({ actions, instrument, pickKeys }: Props) {
  const [expanded, setExpanded] = useState(false)
  const [selected, select] = useState<string>()
  const [scores, setScores] = useState<Score[]>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const account = actions.p.userId ?? 'guest'

  // Opening the guide is the only time we need its three editions. Switching
  // goals or instruments never touches the gallery query or saved filters.
  useEffect(() => {
    if (!expanded) return
    const controller = new AbortController()
    const { signal } = controller
    void api<Schema['Catalog']>('/scores?' + query, { signal, headers: { 'X-Piano-Account': account } })
      .then(({ items }) => {
        if (!signal.aborted) setScores(items)
      })
      .catch(() => {
        if (!signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [expanded, account, retry])

  if (!goals.length) return null
  function toggle() {
    setExpanded(!expanded)
    setScores(undefined)
    setError(false)
  }

  function suggestion(items: Score[]) {
    const keys = instrument ?? currentKeys()
    const { available, choices } = firstPieces(items, keys)
    if (!available.length) return <p role="status">Менуэты для первого занятия пока недоступны.</p>
    const chosen = choices.find((entry) => entry.id === selected) ?? choices[0]
    if (!chosen)
      return (
        <div className="first-piece-note">
          <p role="status">В диапазон {spanLabel(keys)} не помещается ни один из этих менуэтов целиком.</p>
          <button
            type="button"
            className="link"
            aria-haspopup="dialog"
            onClick={() => {
              trigger.current?.focus({ preventScroll: true })
              pickKeys()
            }}
          >
            Проверить клавиши
          </button>
        </div>
      )
    const { score, tip } = chosen
    return (
      <div className="first-piece-choice">
        <fieldset>
          <legend>Что хочется попробовать?</legend>
          {choices.map(({ id, goal }) => (
            <label key={id}>
              <input type="radio" name="first-piece" checked={id === score.id} onChange={() => select(id)} />
              {goal}
            </label>
          ))}
          <small>Начальный уровень{choices.length < available.length && ' · Для ' + spanLabel(keys)}</small>
        </fieldset>
        <div className="first-piece-score">
          <div className="cover">
            <Cover n={score.cover} />
            <PlayButton s={score} p={actions.p} />
          </div>
          <div aria-live="polite" aria-atomic="true" className="first-piece-caption">
            <small>
              {score.composer} · {clock(score.durationMs)}
            </small>
            <h3>{score.title}</h3>
            <p>{tip}</p>
          </div>
          <div className="first-piece-actions">
            <button type="button" className="primary" onClick={() => actions.open(score)}>
              Открыть ноты
            </button>
            <span>Бесплатно · 1 стр.</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className="first-piece"
      onKeyDown={(event) => {
        if (expanded && event.key === 'Escape') {
          toggle()
          trigger.current?.focus()
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="link first-piece-toggle"
        aria-expanded={expanded}
        aria-controls="first-piece"
        onClick={toggle}
      >
        <Piano aria-hidden /> С чего начать? <ChevronDown aria-hidden />
      </button>
      <section id="first-piece" className="first-piece-panel" aria-label="Первая пьеса" hidden={!expanded}>
        {error ? (
          <div className="first-piece-note">
            <p role="alert">Не удалось проверить доступность нот.</p>
            <button
              type="button"
              className="link"
              onClick={() => {
                trigger.current?.focus({ preventScroll: true })
                setError(false)
                setRetry(retry + 1)
              }}
            >
              Повторить
            </button>
          </div>
        ) : scores ? (
          suggestion(scores)
        ) : (
          <p role="status">Подбираем менуэты…</p>
        )}
      </section>
    </div>
  )
}
