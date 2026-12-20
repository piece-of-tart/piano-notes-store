import { useEffect, useRef, useState } from 'react'
import { BookOpen, Check, ChevronDown, Play } from 'lucide-react'
import { api, ApiError, editionCredit, levels, type Schema, type Score, type User } from '../shared'
import {
  outcomes,
  placeLabel,
  positionLabel,
  problems,
  submitCorrection,
  useCorrections,
  type Correction,
} from './shared'
import './corrections.css'

export type OpenEdition = (score: Score, page?: number, positionMs?: number, correction?: Correction) => void
type Props = { user: User; openScore: OpenEdition }
const pageSize = 20

export function CorrectionQueue(props: Props) {
  const [offset, setOffset] = useState(0)
  const start = useRef<HTMLDivElement>(null)
  function move(next: number) {
    setOffset(next)
    start.current?.focus({ preventScroll: true })
    start.current?.scrollIntoView()
  }
  return (
    <div className="correction-pages" ref={start} tabIndex={-1}>
      <QueuePage key={offset} {...props} offset={offset} move={move} />
    </div>
  )
}

function QueuePage({
  user,
  openScore,
  offset,
  move,
}: Props & { offset: number; move: (next: number) => void }) {
  const path = '/corrections?limit=' + (pageSize + 1) + '&offset=' + offset
  const { items, error, retry, update } = useCorrections(path, user.id)
  const [expanded, expand] = useState<string>()
  const [decision, setDecision] = useState<Correction>()
  const moderator = user.role === 'moderator'
  if (error)
    return (
      <p className="error" role="alert">
        {error.message}{' '}
        <button className="studio-link" onClick={retry}>
          Повторить
        </button>
      </p>
    )
  if (!items)
    return (
      <p className="studio-empty" role="status">
        Загружаем замечания…
      </p>
    )
  const more = items.length > pageSize
  const reports = (moderator ? items : items.filter((c) => c.status === 'confirmed')).slice(0, pageSize)
  if (!reports.length)
    return (
      <p className="studio-empty">
        {offset > 0 ? (
          <button className="studio-link" onClick={() => move(0)}>
            Вернуться к началу списка
          </button>
        ) : moderator ? (
          'Пока нет замечаний к изданиям.'
        ) : (
          'Здесь появятся замечания, которые подтвердил редактор.'
        )}
      </p>
    )
  function decided(item: Correction) {
    update(item)
    setDecision(item)
    // A resolved item may move to another page. Refill this page in place.
    if (offset > 0 || more) retry()
  }
  return (
    <section className="correction-queue" aria-label="Замечания к изданиям">
      <h2>{moderator ? 'Замечания читателей' : 'Подтверждённые замечания'}</h2>
      <p className="muted">
        {moderator
          ? 'Проверьте указанную страницу и запись. Ваш ответ увидит читатель, а подтверждённое замечание получит продавец.'
          : 'Исправления можно отправить на проверку как новую версию в разделе «Мои ноты». У покупателей сохранится прежнее издание.'}
      </p>
      {decision && (
        <p role="status" className="studio-notice">
          Замечание № {decision.id.slice(0, 8)} · {outcomes[decision.status]}
        </p>
      )}
      {reports.map((item) => {
        const open = expanded === item.id
        return (
          <article className="correction-row" key={item.id}>
            <div className="correction-summary">
              <div>
                <small>
                  № {item.id.slice(0, 8)} · {new Date(item.createdAt).toLocaleDateString('ru-RU')}
                </small>
                <h3>{item.title}</h3>
                <p>
                  {item.composer} · {levels[item.level]} уровень
                </p>
                {editionCredit(item) && <p>{editionCredit(item)}</p>}
                <p className="muted">
                  Издание № {item.scoreId.slice(-8)}
                  {item.unlisted && ' · Снято с продажи'}
                </p>
              </div>
              <div>
                <span className={'correction-status ' + item.status}>{outcomes[item.status]}</span>
                <p>
                  <strong>{problems[item.kind]}</strong>
                </p>
                <p>{placeLabel(item)}</p>
              </div>
              <button
                type="button"
                className="secondary"
                aria-expanded={open}
                onClick={() => expand(open ? undefined : item.id)}
              >
                {open ? 'Свернуть' : 'Проверить место'} <ChevronDown size={16} aria-hidden />
              </button>
            </div>
            {open && <Inspection item={item} user={user} openScore={openScore} update={decided} />}
          </article>
        )
      })}
      {(offset > 0 || more) && (
        <div className="correction-paging" role="navigation" aria-label="Страницы замечаний">
          <button
            type="button"
            className="secondary"
            disabled={!offset}
            onClick={() => move(offset - pageSize)}
          >
            Назад
          </button>
          <span>{offset / pageSize + 1}</span>
          <button
            type="button"
            className="secondary"
            disabled={!more}
            onClick={() => move(offset + pageSize)}
          >
            Далее
          </button>
        </div>
      )}
    </section>
  )
}

function Inspection({
  item,
  user,
  openScore,
  update,
}: Props & { item: Correction; update: (c: Correction) => void }) {
  const [score, setScore] = useState<Score>()
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const [busy, setBusy] = useState(false)
  // The moderation catalog excludes withdrawn editions. Resolve exactly the
  // reported edition before enabling the playback button (a user gesture).
  useEffect(() => {
    const request = new AbortController()
    const { signal } = request
    api<Score>('/scores/' + item.scoreId, {
      signal,
      cache: 'no-store',
      headers: { 'X-Piano-Account': user.id },
    })
      .then((s) => {
        if (s.id !== item.scoreId || !s.owned) throw new Error('Нет доступа к этому изданию.')
        if (!signal.aborted) setScore(s)
      })
      .catch((e) => {
        if (!signal.aborted) setError(e.message)
      })
    return () => request.abort()
  }, [user.id, item.scoreId, attempt])
  async function decide(status: Schema['CorrectionDecision']['status']) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      update(await submitCorrection('/corrections/' + item.id, user.id, { status }))
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 403
          ? 'Своё замечание или издание должен проверить другой редактор.'
          : (e as Error).message,
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="correction-inspection">
      {score ? (
        <>
          <div className="studio-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => openScore(score, item.page, undefined, item)}
            >
              <BookOpen size={16} aria-hidden /> Открыть стр. {item.page}
            </button>
            {item.positionMs !== undefined && (
              <button
                type="button"
                className="secondary"
                onClick={() => openScore(score, item.page, item.positionMs, item)}
              >
                <Play size={16} aria-hidden /> Слушать с {positionLabel(item.positionMs)}
              </button>
            )}
          </div>
          {user.role === 'moderator' && item.status === 'pending' && (
            <div className="studio-actions">
              <button type="button" className="primary" disabled={busy} onClick={() => decide('confirmed')}>
                <Check size={16} aria-hidden /> Подтвердить ошибку
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => decide('unverified')}
              >
                Не удалось воспроизвести
              </button>
            </div>
          )}
        </>
      ) : (
        !error && <span role="status">Ищем издание…</span>
      )}
      {error && (
        <p role="alert" className="error">
          {error}{' '}
          {!score && (
            <button
              className="studio-link"
              onClick={() => {
                setError('')
                retry((n) => n + 1)
              }}
            >
              Повторить
            </button>
          )}
        </p>
      )}
    </div>
  )
}
