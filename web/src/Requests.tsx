import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ListMusic, LoaderCircle, RefreshCw, Search, Send, Trash2 } from 'lucide-react'
import { Difficulty } from './shared/ScoreControls'
import { api, ApiError, levels, type Schema, type User } from './shared'
import { MatchReport, RequestResult } from './RequestResults'
import { requestLimit as limit, sameRequest } from './requestMatches'
import { changedAccount, useRequestCheck } from './useRequestCheck'
import './requests.css'

type Piece = Schema['PieceRequest']
type Draft = Omit<Piece, 'id'>
type Props = {
  go: (path: string, requestedLevel?: number) => void
  initial?: Draft
  user: User
  viewing?: boolean
}
const plurals = new Intl.PluralRules('ru')

function votes(n: number) {
  const category = plurals.select(n)
  return n + (category === 'one' ? ' голос' : category === 'few' ? ' голоса' : ' голосов')
}

function useRequestList<T>(path: string, account?: string, blocked?: () => void) {
  const [items, setItems] = useState<T[]>()
  const [problem, setProblem] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    api<T[]>(path, {
      signal,
      cache: 'no-store',
      redirect: 'error',
      headers: account ? { 'X-Piano-Account': account } : undefined,
    })
      .then((list) => {
        if (!signal.aborted) setItems(list)
      })
      .catch((e) => {
        if (signal.aborted) return
        if (blocked && changedAccount(e)) return blocked()
        setProblem(e.message)
      })
    return () => controller.abort()
  }, [path, account, attempt, blocked])

  function reload() {
    setItems(undefined)
    setProblem('')
    retry((n) => n + 1)
  }

  const pending = problem ? (
    <div className="request-alert">
      <p className="error" role="alert">
        {problem}
      </p>
      <button type="button" className="secondary" onClick={reload}>
        Повторить
      </button>
    </div>
  ) : (
    <p role="status" className="muted">
      Загружаем заявки…
    </p>
  )
  return { items, setItems, reload, pending }
}

function PieceName({ piece }: { piece: Draft }) {
  return (
    <div className="request-piece">
      <strong dir="auto">{piece.title}</strong>
      <span dir="auto">{piece.artist}</span>
    </div>
  )
}

export function Requests(props: Props) {
  return <RequestSession key={props.user.id} {...props} />
}

function RequestSession(props: Props) {
  const [lost, setLost] = useState(false)
  const blocked = useCallback(() => setLost(true), [])
  if (lost)
    return (
      <section className="wrap request-page">
        <h1>Мои заявки</h1>
        <p role="alert" className="error">
          Аккаунт изменился или сеанс закончился. Обновите страницу для входа.
        </p>
        <button type="button" className="secondary" onClick={() => location.reload()}>
          Обновить страницу
        </button>
      </section>
    )
  return <MyRequests {...props} blocked={blocked} />
}

function MyRequests({ user, initial, go, viewing = false, blocked }: Props & { blocked: () => void }) {
  const { items, setItems, reload, pending } = useRequestList<Piece>('/requests', user.id, blocked)
  const [title, setTitle] = useState(initial?.title || '')
  const [artist, setArtist] = useState(initial?.artist || '')
  const [level, setLevel] = useState(initial?.level || 1)
  const [previous, setPrevious] = useState(initial)
  const [suggestion, setSuggestion] = useState<Draft>()
  function fill(draft: Draft) {
    setTitle(draft.title)
    setArtist(draft.artist)
    setLevel(draft.level)
    setSuggestion(undefined)
  }
  // Another "Хочу другой уровень" in the score overlay may propose a
  // different edition. Never overwrite an unfinished private draft.
  if (initial && previous !== initial) {
    setPrevious(initial)
    if (title || artist) setSuggestion(initial)
    else fill(initial)
  }
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const listHeading = useRef<HTMLHeadingElement>(null)
  const titleField = useRef<HTMLInputElement>(null)
  const applyDraft = useRef<HTMLButtonElement>(null)
  const lastDraft = useRef(initial)
  const full = (items?.length ?? 0) >= limit
  const verify = useRequestCheck(user.id, viewing, setItems, blocked, listHeading)
  const mutation = useRef<AbortController | null>(null)
  const origin = useRef<HTMLButtonElement | null>(null)
  useEffect(() => () => mutation.current?.abort(), [])
  const checked = !!verify.results || verify.error
  const { forgetPlace } = verify
  useLayoutEffect(() => {
    if (!initial || initial === lastDraft.current) return
    lastDraft.current = initial
    forgetPlace()
    const target = applyDraft.current ?? titleField.current
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center' })
  }, [initial, forgetPlace])

  function checkAll() {
    if (busy || verify.checking || viewing) return
    confirmRemoval('')
    verify.check()
    listHeading.current?.focus({ preventScroll: true })
    listHeading.current?.scrollIntoView({
      block: matchMedia('(max-width: 745px)').matches ? 'start' : 'nearest',
    })
  }

  function confirmRemoval(id: string, button?: HTMLButtonElement) {
    origin.current = button ?? null
    setRemoving(id)
    setError('')
    setNotice('')
  }

  async function change(body: Schema['PieceRequestChange']) {
    if (!items || busy) return
    verify.cancel(body.action === 'remove')
    const controller = new AbortController()
    mutation.current = controller
    const { signal } = controller
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updated = await api<Piece[]>('/requests', {
        method: 'POST',
        signal,
        redirect: 'error',
        headers: { 'X-Piano-Account': user.id, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (signal.aborted) return
      setItems(updated)
      setRemoving('')
      if (body.action === 'remove') {
        verify.removed(updated)
        setNotice('Заявка удалена')
        listHeading.current?.focus({ preventScroll: true })
      } else {
        const exists = items.some(
          (piece) => sameRequest(piece, body) && updated.some((row) => row.id === piece.id),
        )
        setNotice(exists ? 'Такая заявка уже есть' : 'Заявка отправлена')
        if (!exists) {
          setTitle('')
          setArtist('')
        }
      }
    } catch (e) {
      // Another tab may have switched accounts or filled the last free slot.
      if (signal.aborted) return
      if (changedAccount(e)) return blocked()
      verify.cancel()
      if (e instanceof ApiError && e.status === 400) {
        setRemoving('')
        reload()
      }
      setError((e as Error).message)
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !items || full) return
    const clean = (text: string) => text.normalize('NFC').trim().replace(/\s+/gu, ' ')
    const draft = { title: clean(title), artist: clean(artist), level }
    confirmRemoval('')
    if ([draft.title, draft.artist].some((text) => !text || [...text].length > 120)) {
      setError('Укажите название и исполнителя или композитора. В каждом поле от 1 до 120 символов.')
    } else if (/@|https?:|www\./i.test(title + ' ' + artist)) {
      setError('Уберите ссылки и контактные данные.')
    } else {
      void change({ action: 'add', ...draft })
    }
  }

  return (
    <section className="wrap request-page">
      <button type="button" className="link" onClick={() => go('/')}>
        <ArrowLeft aria-hidden />В каталог
      </button>
      <header>
        <h1>Мои заявки</h1>
        {!!items?.length ? (
          <>
            <p>Узнайте, какие ноты уже есть в каталоге.</p>
            <button
              type="button"
              className="primary request-check"
              disabled={verify.checking || busy || viewing}
              onClick={checkAll}
            >
              {verify.checking ? (
                <LoaderCircle aria-hidden className="spin" />
              ) : checked ? (
                <RefreshCw aria-hidden />
              ) : (
                <Search aria-hidden />
              )}
              {verify.checking ? 'Проверяем…' : checked ? 'Проверить ещё раз' : 'Проверить все заявки'}
            </button>
          </>
        ) : (
          <p>Какие пьесы вы хотели бы сыграть?</p>
        )}
      </header>
      <div className="request-columns">
        <form
          className="request-form"
          aria-label="Предложить пьесу"
          onSubmit={submit}
          onInput={() => confirmRemoval('')}
        >
          <h2>Предложить пьесу</h2>
          {suggestion && (
            <div className="request-suggestion">
              <strong>Из карточки</strong>
              <p>
                {suggestion.title} · {suggestion.artist} · {levels[suggestion.level]} уровень
              </p>
              <button
                type="button"
                ref={applyDraft}
                className="link"
                disabled={busy}
                onClick={() => {
                  confirmRemoval('')
                  fill(suggestion)
                  requestAnimationFrame(() => titleField.current?.focus())
                }}
              >
                Заполнить из карточки
              </button>
              <button
                type="button"
                className="link"
                onClick={() => {
                  setSuggestion(undefined)
                  requestAnimationFrame(() => titleField.current?.focus())
                }}
              >
                Оставить черновик
              </button>
            </div>
          )}
          <p>Предоплата не нужна. Заявка помогает нам выбирать репертуар, но не гарантирует выпуск нот.</p>
          <label>
            Название пьесы
            <input
              className="field"
              ref={titleField}
              name="title"
              autoComplete="off"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
              maxLength={120}
              required
            />
          </label>
          <label>
            Исполнитель или композитор
            <input
              className="field"
              name="artist"
              autoComplete="off"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              disabled={busy}
              maxLength={120}
              required
            />
          </label>
          <label>
            Уровень сложности
            <select
              className="field"
              name="level"
              value={level}
              onChange={(e) => setLevel(Number(e.target.value))}
              disabled={busy}
            >
              {levels.slice(1).map((level, i) => (
                <option value={i + 1} key={level}>
                  {level}
                </option>
              ))}
            </select>
          </label>
          <p>
            Модератор увидит название, исполнителя и уровень без вашего имени. Не указывайте ссылки и личные
            данные.
          </p>
          {full && <p className="request-full">У вас уже 20 заявок. Удалите одну, чтобы добавить новую.</p>}
          {error && !removing && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="primary" disabled={!items || busy || full}>
            <Send aria-hidden />
            Отправить заявку
          </button>
          {notice && (
            <p className="request-notice" role="status">
              {notice}
            </p>
          )}
        </form>
        <div className="request-history">
          <h2 tabIndex={-1} ref={listHeading}>
            Отправленные
            {items && (
              <span className="count">
                {items.length} из {limit}
              </span>
            )}
          </h2>
          {verify.checking ? (
            <p className="request-progress" role="status">
              Сверяем заявки с каталогом…
            </p>
          ) : verify.error ? (
            <div className="request-alert">
              <p role="alert" className="error">
                Не удалось проверить каталог.
              </p>
              <button type="button" className="secondary" disabled={busy || viewing} onClick={checkAll}>
                Повторить
              </button>
            </div>
          ) : (
            verify.results && !!items?.length && <MatchReport results={verify.results} />
          )}
          {!items ? (
            pending
          ) : items.length === 0 ? (
            <div className="request-empty">
              <ListMusic aria-hidden size={34} />
              <h3>Пока нет заявок</h3>
              <p>Здесь появятся предложенные вами пьесы. Заявку можно удалить в любой момент.</p>
            </div>
          ) : (
            <ul className="request-list" aria-label="Мои заявки">
              {items.map((piece) => {
                const row = verify.results?.get(piece.id)
                const confirming = removing === piece.id
                return (
                  <li key={piece.id} tabIndex={-1}>
                    <PieceName piece={piece} />
                    <Difficulty level={piece.level} />
                    <button
                      className="icon"
                      type="button"
                      aria-label={'Удалить заявку «' + piece.title + '»'}
                      disabled={busy || confirming}
                      onClick={(event) => confirmRemoval(piece.id, event.currentTarget)}
                    >
                      <Trash2 aria-hidden />
                    </button>
                    {row && (
                      <div className="request-response" hidden={confirming} inert={verify.checking || busy}>
                        <RequestResult
                          key={row.status}
                          row={row}
                          go={go}
                          open={(id, button) => {
                            verify.remember(id, button)
                            go('/requests?score=' + encodeURIComponent(id), piece.level)
                          }}
                          remove={(button) => confirmRemoval(piece.id, button)}
                        />
                      </div>
                    )}
                    {confirming && (
                      <div className="request-confirm">
                        <p>Удалить заявку? Она исчезнет из списка, а ваш голос за пьесу будет снят.</p>
                        <button
                          type="button"
                          className="secondary"
                          autoFocus
                          disabled={busy}
                          onClick={() => {
                            const button = origin.current
                            confirmRemoval('')
                            requestAnimationFrame(() => button?.focus())
                          }}
                        >
                          Отмена
                        </button>
                        <button
                          type="button"
                          className="link"
                          disabled={busy}
                          onClick={() => change({ action: 'remove', id: piece.id })}
                        >
                          Удалить
                        </button>
                        {error && (
                          <p className="error" role="alert">
                            {error}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

export function RequestSummary() {
  const { items, pending } = useRequestList<Schema['RequestedPiece']>('/requests/summary')
  return (
    <section className="request-summary">
      <h2>Запросы на пьесы</h2>
      {!items ? (
        pending
      ) : !items.length ? (
        <p className="muted">Пока нет заявок</p>
      ) : (
        <>
          <p className="muted">До 100 самых востребованных вариантов. Каждый уровень учитывается отдельно.</p>
          <ol className="request-list" aria-label="Запросы на пьесы">
            {items.map((piece, i) => (
              <li key={JSON.stringify([piece.title, piece.artist, piece.level])}>
                <span aria-hidden className="request-rank">
                  {i + 1}
                </span>
                <PieceName piece={piece} />
                <Difficulty level={piece.level} />
                <strong className="request-votes">{votes(piece.count)}</strong>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}
