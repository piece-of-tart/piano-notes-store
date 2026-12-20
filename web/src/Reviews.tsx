import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Star } from 'lucide-react'
import { api, type Schema, type Score, type User } from './shared'
import './reviews.css'

type Summary = Schema['ReviewSummary']
type Difficulty = Schema['Review']['difficulty']
const difficulties = [
  ['easier', 'Легче'],
  ['asListed', 'Как указано'],
  ['harder', 'Труднее'],
] as const
const plurals = new Intl.PluralRules('ru')
const average = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 })

function votes(n: number) {
  const category = plurals.select(n)
  return n + (category === 'one' ? ' оценка' : category === 'few' ? ' оценки' : ' оценок')
}

function Breakdown({ summary }: { summary: Summary }) {
  const [expanded, setExpanded] = useState(false)
  const { count, asListed } = summary
  return (
    <>
      <button
        type="button"
        className="rating-summary"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span>
          <Star aria-hidden fill="currentColor" size={16} />{' '}
          <strong>{average.format(summary.average)} из 5</strong> · {votes(count)}
        </span>
        <span>
          Сложность совпала у {asListed} из {count}
        </span>
        <ChevronDown size={16} aria-hidden />
      </button>
      {expanded && (
        <dl className="rating-counts" aria-label="Как покупатели оценили сложность">
          {difficulties.map(([value, name]) => (
            <div key={value}>
              <dt>{name}</dt>
              <dd>{summary[value]}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
}

export function Reviews({ s, user }: { s: Score; user: User | null }) {
  if (s.state !== 'published' && s.state !== 'unlisted') return null
  const account = user?.id ?? 'guest'
  return <EditionReviews key={s.id + ':' + account} id={s.id} account={account} />
}

function EditionReviews({ id, account }: { id: string; account: string }) {
  const path = '/scores/' + id + '/reviews'
  const [summary, setSummary] = useState<Summary>()
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [rating, setRating] = useState(0)
  const [difficulty, setDifficulty] = useState<Difficulty>()
  const [busy, setBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const edit = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    api<Summary>(path, { signal, headers: { 'X-Piano-Account': account } })
      .then((data) => {
        if (!signal.aborted) setSummary(data)
      })
      .catch((e) => {
        if (!signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [path, account, retry])

  useEffect(() => {
    if (editing) {
      const current = form.current
      const first = current?.querySelector('input:checked') || current?.querySelector('input')
      if (first instanceof HTMLInputElement) first.focus({ preventScroll: true })
      current?.scrollIntoView({ block: 'nearest' })
    }
  }, [editing])

  function finish() {
    setEditing(false)
    setRemoving(false)
    setError('')
    requestAnimationFrame(() => edit.current?.focus())
  }
  async function change(body: Schema['ReviewChange']) {
    setBusy(true)
    setError('')
    try {
      const next = await api<Summary>(path, {
        method: 'POST',
        headers: { 'X-Piano-Account': account, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      setSummary(next)
      setMessage(next.mine ? 'Оценка сохранена' : 'Оценка удалена')
      finish()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!summary) {
    return error ? (
      <button
        type="button"
        className="link rating-retry"
        onClick={() => {
          setError('')
          setRetry((n) => n + 1)
        }}
      >
        Загрузить оценки повторно
      </button>
    ) : null
  }
  if (!summary.count && !summary.canReview) return null
  const mine = summary.mine
  return (
    <section className="edition-ratings" aria-label="Оценки покупателей">
      {summary.count > 0 && <Breakdown summary={summary} />}
      {summary.canReview && !editing && (
        <div className="rating-edit">
          {mine && (
            <span>
              Ваша оценка — {mine.rating} из 5 ·{' '}
              {difficulties.find(([value]) => value === mine.difficulty)?.[1]}
            </span>
          )}
          <button
            type="button"
            ref={edit}
            className="link"
            onClick={() => {
              setRating(mine?.rating || 0)
              setDifficulty(mine?.difficulty)
              setMessage('')
              setEditing(true)
            }}
          >
            {!mine && <Star aria-hidden />}
            {mine ? 'Изменить оценку' : 'Оценить издание'}
          </button>
        </div>
      )}
      <span className="muted" role="status">
        {message}
      </span>
      {editing && (
        <form
          ref={form}
          onSubmit={(event) => {
            event.preventDefault()
            if (rating && difficulty && !busy && !removing)
              void change({ action: 'save', review: { rating, difficulty } })
          }}
        >
          <fieldset disabled={busy || removing}>
            <legend>Ваша оценка издания</legend>
            <div className="rating-stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n}>
                  <input
                    type="radio"
                    name="rating"
                    aria-label={n + ' из 5'}
                    checked={rating === n}
                    onChange={() => setRating(n)}
                  />
                  <Star size={26} aria-hidden fill={n <= rating ? 'currentColor' : 'none'} />
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset disabled={busy || removing}>
            <legend>Как вам сложность?</legend>
            <div className="rating-level">
              {difficulties.map(([value, name]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="difficulty"
                    checked={difficulty === value}
                    onChange={() => setDifficulty(value)}
                  />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {removing ? (
            <div className="rating-actions">
              <strong>Удалить вашу оценку?</strong>
              <button
                type="button"
                className="link rating-remove"
                disabled={busy}
                onClick={() => void change({ action: 'remove' })}
              >
                Да, удалить
              </button>
              <button type="button" className="link" disabled={busy} onClick={() => setRemoving(false)}>
                Назад
              </button>
            </div>
          ) : (
            <div className="rating-actions">
              <button type="submit" className="primary" disabled={!rating || !difficulty || busy}>
                Сохранить оценку
              </button>
              <button type="button" className="link" disabled={busy} onClick={finish}>
                Отмена
              </button>
              {mine && (
                <button
                  type="button"
                  className="link rating-remove"
                  disabled={busy}
                  onClick={() => setRemoving(true)}
                >
                  Удалить оценку
                </button>
              )}
            </div>
          )}
        </form>
      )}
    </section>
  )
}
