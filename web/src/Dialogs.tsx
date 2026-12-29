import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from 'react'
import {
  CheckCircle2,
  X,
  Download,
  FileMusic,
  Clock,
  ShoppingBag,
  ArrowRight,
  ShieldCheck,
  MessageSquarePlus,
} from 'lucide-react'
import {
  api,
  ApiError,
  editionCredit,
  levels,
  post,
  mediaUrl,
  price,
  Cover,
  clock,
  type Score,
  type Schema,
  type Order,
  type User,
} from './shared'
import { Difficulty, Favorite, FavoriteStatus, type Actions } from './Catalog'
import { PlayerBar } from './Playback'
import { Share } from './ShareLink'
import { SharedExercise, useSharedExercise } from './player/SharedExercise'
import type { Technique } from './player/Technique'
import { keyName, symbol } from './tonality/keys'
import { Reviews } from './Reviews'
import { ScoreReader, type ReaderFeedback } from './reader/ScoreReader'
import { CorrectionMarker } from './reader/CorrectionMarker'
import { pageAt } from './reader/pageCues'
import { EditionCycles } from './CycleShelf'
import { EditionSource } from './EditionSource'
import { ScoreStories } from './journal/ScoreStories'
import { Credit } from './composers/Composers'
import { StudyTools } from './study/StudyTools'
import { Editions, KeyWarning, RangeButton, SingleRange, useComparison } from './instrument/EditionRanges'
import { ThemeComparison } from './instrument/ThemeComparison'
import { genres } from './genres'
import { OrderEdition, purchasedScore } from './Orders'

// Keep lesson text and timing tables out of the initial gallery download.
// A failed guide fetch must never prevent access to the score or the player.
const Guide = lazy(() =>
  import('./ScoreGuide').then(
    ({ ScoreGuide }) => ({ default: ScoreGuide }),
    () => ({ default: () => <small role="status">Не удалось загрузить подсказки к нотам.</small> }),
  ),
)

const pausedMessage = 'Новые заказы временно недоступны. Плеер и библиотека работают.'

export function useSalesStatus(enabled: boolean) {
  const [notice, setNotice] = useState<string>()
  const [checking, setChecking] = useState(false)
  const request = useRef<AbortController | null>(null)
  const check = useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setChecking(true)
    const { signal } = controller
    try {
      const { paused } = await api<{ paused: boolean }>('/sales-status', { signal, cache: 'no-store' })
      if (!signal.aborted) setNotice(paused === false ? '' : pausedMessage)
    } catch {
      if (!signal.aborted) setNotice('Не удалось проверить доступность новых заказов.')
    } finally {
      if (!signal.aborted) setChecking(false)
    }
  }, [])
  useEffect(() => {
    if (!enabled) return
    void check()
    const timer = window.setInterval(check, 30_000)
    return () => {
      request.current?.abort()
      window.clearInterval(timer)
    }
  }, [enabled, check])
  function pause() {
    // An earlier status response must not override a newer checkout refusal.
    request.current?.abort()
    setChecking(false)
    setNotice(pausedMessage)
  }
  return { notice, checking, check, pause, blocked: notice !== '' }
}

type SalesStatus = ReturnType<typeof useSalesStatus>

export function SalesNotice({ sales }: { sales: SalesStatus }) {
  if (!sales.notice) return null
  return (
    <div className="sales-notice">
      <span role="status">{sales.notice}</span>
      <button className="link" type="button" disabled={sales.checking} onClick={sales.check}>
        {sales.checking ? 'Проверяем…' : 'Обновить статус'}
      </button>
    </div>
  )
}

export function Modal({
  children,
  close,
  wide = false,
  title,
}: {
  children: ReactNode
  close: () => void
  wide?: boolean
  title: string
}) {
  const node = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = node.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      aria-label={title}
      ref={node}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === node.current) close()
      }}
    >
      <div className="dialogBody">
        <button type="button" className="icon dismiss" aria-label="Закрыть" onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  )
}

type DetailProps = {
  pending: boolean
  wantedLevel?: number
  technique?: Technique
  techniqueOrigin?: string
  tryTechnique: (trial: Technique) => void
  s: Score
  initialPage?: number
  correction?: Schema['Correction']
  feedback: ReaderFeedback
  studio: boolean
  actions: Actions
  user: User | null
  sales: SalesStatus
  buy: (order: Order, exerciseHash: string) => void
  signIn: () => void
  choose: (id: string) => void
  browse: (path: string) => void
  readStory: (path: string, page: number) => void
}

export function Details(props: DetailProps) {
  // Comparing editions should keep the selected instrument, while an order,
  // preview or download must always belong to exactly one edition.
  const comparison = useComparison(props.s.id, props.pending)
  return <Edition key={props.s.id} {...props} comparison={comparison} />
}

function Edition({
  pending,
  comparison,
  wantedLevel,
  technique,
  techniqueOrigin,
  tryTechnique,
  initialPage,
  correction,
  feedback,
  s: edition,
  studio,
  actions,
  user,
  sales,
  buy,
  signIn,
  choose,
  browse,
  readStory,
}: DetailProps & { comparison: ReturnType<typeof useComparison> }) {
  const { exercise, lesson, suggestedBar, dismiss } = useSharedExercise(edition, actions.p, studio, technique)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [preview, showPreview] = useState(false)
  const readerPage = useRef(1)
  const canPreview =
    studio && edition.owned && edition.price > 0 && (user?.role === 'seller' || user?.role === 'moderator')
  const asGuest = canPreview && preview
  const s = asGuest ? { ...edition, owned: false } : edition
  const otherLevel = [1, 2, 3].find((n) => n !== s.level && !s.arrangements?.some((a) => a.level === n))
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const [key] = useState(() => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'))
  async function purchase() {
    if (studio) return
    if (!user) {
      signIn()
      return
    }
    setBusy(true)
    setProblem('')
    try {
      const order = await post<Order>('/orders', { scoreId: s.id, key })
      if (active.current) buy(order, exercise ? location.hash : '')
    } catch (e) {
      if (!active.current) return
      if (e instanceof ApiError && e.status === 503) sales.pause()
      else setProblem((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function download(file: string) {
    setProblem('')
    try {
      const data = await api<{ url: string }>('/media/' + s.id + '/' + file)
      const link = document.createElement('a')
      link.href = data.url
      link.download = s.title + (file === 'pdf' ? '.pdf' : '.mid')
      link.click()
    } catch (e) {
      setProblem((e as Error).message)
    }
  }
  return (
    <div className={s.owned ? 'details reading' : 'details'}>
      <div className="edition-info">
        {s.owned && (
          <div className="reading-art">
            <Cover n={s.cover} />
          </div>
        )}
        <h2>{s.title}</h2>
        <p className="muted">
          {studio ? s.composer : <Credit score={s} go={browse} />}
          {!s.arrangements && !s.excerpt && s.arranger && ' · Аранжировка — ' + s.arranger}
        </p>
        {s.excerpt && !s.arrangements && <p className="excerpt-credit">{editionCredit(s)}</p>}
        {correction && !asGuest && <CorrectionMarker issue={correction} score={s} p={actions.p} />}
        {(exercise !== undefined || techniqueOrigin) && (
          <SharedExercise
            exercise={exercise}
            technique={technique}
            techniqueOrigin={techniqueOrigin}
            instrument={comparison.instrument}
            score={s}
            p={actions.p}
            dismiss={dismiss}
            lesson={lesson}
            signIn={user ? undefined : signIn}
          />
        )}
        {canPreview && (
          <div className="studio-preview" role="group" aria-label="Режим просмотра">
            {[false, true].map((guest) => (
              <button
                type="button"
                key={String(guest)}
                aria-pressed={asGuest === guest}
                onClick={() => {
                  if (asGuest === guest) return
                  actions.p.stop()
                  setExpanded(false)
                  showPreview(guest)
                }}
              >
                {guest ? 'Глазами покупателя' : 'Все файлы'}
              </button>
            ))}
          </div>
        )}
        <Editions score={s} choose={choose} comparison={comparison} />
        {wantedLevel && wantedLevel !== s.level && (
          <p className="wanted-level" role="status">
            В заявке — {levels[wantedLevel].toLowerCase()} уровень. Сейчас открыт{' '}
            {levels[s.level].toLowerCase()}.
          </p>
        )}
        {!studio && s.arrangements && (
          <ThemeComparison key={user?.id ?? 'guest'} score={s} p={actions.p} choose={choose} />
        )}
        <div className="details-meta">
          {!s.arrangements && <Difficulty level={s.level} />}
          {s.tonality &&
            (studio ? (
              <span className="edition-key">{keyName(s.tonality)}</span>
            ) : (
              <button
                type="button"
                className="edition-key"
                title={'Найти пьесы в этой тональности · ' + symbol(s.tonality)}
                onClick={() => browse('/?tonality=' + encodeURIComponent(s.tonality!))}
              >
                {keyName(s.tonality)}
              </button>
            ))}
          <span>
            <FileMusic />
            {s.pages} стр.
          </span>
          <span>
            <Clock />
            {clock(s.durationMs)}
          </span>
          {s.price === 0 && <strong>Бесплатно</strong>}
          {!s.arrangements && s.keyboard && <RangeButton piece={s.keyboard} comparison={comparison} />}
        </div>
        <KeyWarning piece={s.keyboard} comparison={comparison} />
        {!s.arrangements && s.keyboard && <SingleRange piece={s.keyboard} comparison={comparison} />}
        {s.genres?.length > 0 && (
          <div className="edition-tags">
            {s.genres.map((tag) => (
              <button type="button" key={tag} onClick={() => browse('/?genre=' + tag)}>
                {genres[tag]}
              </button>
            ))}
          </div>
        )}
      </div>
      {!s.owned && (
        <Suspense fallback={null}>
          <Guide s={s} p={actions.p} tryTechnique={studio ? undefined : tryTechnique} />
        </Suspense>
      )}
      {s.owned ? (
        <div className="reading-paper">
          <ScoreReader
            score={s}
            pageRef={readerPage}
            browse={studio ? undefined : browse}
            suggestedBar={suggestedBar}
            feedback={studio ? undefined : feedback}
            initialPage={initialPage}
            p={actions.p}
            userId={user?.id}
            cue={pageAt(s, actions.p.current(s) ? actions.p.position : (exercise?.start ?? 0))}
          />
        </div>
      ) : (
        <button
          className={'sheet' + (expanded ? ' zoomed' : '')}
          onClick={() => setExpanded(!expanded)}
          aria-label={expanded ? 'Свернуть ноты' : 'Увеличить ноты'}
          aria-expanded={expanded}
        >
          <img src={mediaUrl(s, 'preview.png')} alt={'Фрагмент нот «' + s.title + '»'} />
        </button>
      )}
      <div className="edition-tools">
        <PlayerBar p={actions.p} score={s} inline />
        {s.owned && (
          <Suspense fallback={null}>
            <Guide s={s} p={actions.p} />
          </Suspense>
        )}
        <FavoriteStatus actions={actions} />
        {!s.owned && !asGuest && <SalesNotice sales={sales} />}
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        <div className="buy">
          {s.owned ? (
            <>
              <button className="primary" onClick={() => download('pdf')}>
                <Download />
                Скачать PDF
              </button>
              <button className="secondary" onClick={() => download('midi')}>
                <Download />
                MIDI
              </button>
            </>
          ) : (
            <>
              <div className="deal">
                <strong>{price(s.price)}</strong>
                <small>PDF + MIDI</small>
              </div>
              <button
                className="primary"
                disabled={pending || asGuest || busy || sales.blocked}
                onClick={purchase}
              >
                <ShoppingBag />
                Купить ноты
              </button>
            </>
          )}
          {!asGuest && <Favorite s={s} actions={actions} />}
        </div>
        {s.owned && !studio && (
          <StudyTools key={user?.id ?? 'guest'} account={user?.id ?? 'guest'} score={s} go={browse} />
        )}
        <div className="score-footer">
          {!studio && s.state === 'published' && otherLevel && (
            <button
              type="button"
              className="link"
              onClick={() => actions.suggest({ title: s.title, artist: s.composer, level: otherLevel })}
            >
              <MessageSquarePlus size={16} /> Хочу другой уровень
            </button>
          )}
          {asGuest ? (
            <small>Предпросмотр витрины · фрагмент {clock(s.previewMs)}</small>
          ) : (
            <>
              {!s.owned && <small className="testmode">Тестовая оплата без списания средств</small>}
              <Share s={s} />
            </>
          )}
        </div>
        {!studio && s.state === 'published' && <EditionCycles score={s} go={browse} />}
        {!studio && s.state === 'published' && s.price === 0 && (
          <ScoreStories score={s} browse={(path) => readStory(path, readerPage.current)} />
        )}
        <EditionSource score={s} browse={browse} />
        <Reviews s={s} user={user} />
      </div>
    </div>
  )
}

export function Auth({
  done,
  requesting,
  reporting,
}: {
  done: (u: User) => void
  requesting?: boolean
  reporting?: boolean
}) {
  const [newAccount, setNew] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErr('')
    setBusy(true)
    const form = new FormData(e.currentTarget)
    try {
      done(await post<User>(newAccount ? '/register' : '/login', Object.fromEntries(form.entries())))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="auth" onSubmit={submit}>
      <h2>{newAccount ? 'Регистрация' : 'Вход'}</h2>
      <p className="muted">
        {reporting
          ? 'Войдите, чтобы отправить замечание редактору. Место в нотах сохранено. Вы сможете проверить его перед отправкой.'
          : requesting
            ? 'Войдите, чтобы предложить пьесу и управлять своими заявками. Выбранные данные появятся в форме.'
            : 'Войдите, чтобы открыть покупки и синхронизировать избранное на всех устройствах.'}
      </p>
      {newAccount && (
        <label>
          Имя
          <input className="field" name="name" autoComplete="name" required maxLength={100} />
        </label>
      )}
      <label>
        Электронная почта
        <input
          className="field"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="name@example.com"
        />
      </label>
      <label>
        Пароль
        <input
          className="field"
          name="password"
          type="password"
          required
          minLength={8}
          maxLength={72}
          autoComplete={newAccount ? 'new-password' : 'current-password'}
          placeholder="От 8 символов"
        />
      </label>
      {err && (
        <div role="alert" className="error">
          {err}
        </div>
      )}
      <button className="primary" disabled={busy}>
        {newAccount ? 'Зарегистрироваться' : 'Войти'}
      </button>
      <button
        className="link"
        type="button"
        onClick={() => {
          setNew(!newAccount)
          setErr('')
        }}
      >
        {newAccount ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт'}
      </button>
    </form>
  )
}

export function Checkout({ id, go }: { id: string; go: (path: string) => void }) {
  const [order, setOrder] = useState<Order>()
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setProblem('')
    api<Order>('/orders/' + id, { signal: controller.signal })
      .then(setOrder)
      .catch((e) => {
        if (!controller.signal.aborted) setProblem(e.message)
      })
    return () => controller.abort()
  }, [id, retry])
  function openPurchase(order: Order) {
    // Carry only the fragment for this specific edition through local checkout.
    // The destination rechecks bounds, hand and access against the loaded score.
    const exercise = location.hash.startsWith('#exercise=1.' + order.scoreId + '.') ? location.hash : ''
    go(purchasedScore(order) + exercise)
  }
  async function confirm(status: string) {
    setBusy(true)
    setProblem('')
    try {
      setOrder(await post<Order>('/orders/' + id + '/simulate', { status }))
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="wrap">
      <div className="payment">
        <div className="test">
          <ShieldCheck />
          Тестовая оплата
        </div>
        {problem && (
          <p className="error" role="alert">
            {problem}{' '}
            <button className="link" onClick={() => setRetry(retry + 1)}>
              Проверить статус
            </button>
          </p>
        )}
        {!order ? (
          !problem && <div role="status">Загружаем заказ…</div>
        ) : order.status === 'pending' ? (
          <>
            <h1>Ваш заказ</h1>
            <div className="summary">
              <div>
                <b>{order.title}</b>
                <OrderEdition order={order} />
              </div>
              <b>{price(order.amount)}</b>
            </div>
            <p>Деньги не спишутся. После подтверждения файлы появятся в вашей библиотеке.</p>
            <button className="primary" disabled={busy} onClick={() => confirm('paid')}>
              {busy ? 'Ждём подтверждения…' : 'Подтвердить оплату'}
            </button>
            <button className="link" disabled={busy} onClick={() => confirm('cancelled')}>
              Отменить заказ
            </button>
          </>
        ) : order.status === 'paid' ? (
          <>
            <h1>
              <CheckCircle2 /> Покупка готова
            </h1>
            <div>
              <b>{order.title}</b>
              <OrderEdition order={order} />
            </div>
            <button className="primary" onClick={() => openPurchase(order)}>
              Открыть ноты <ArrowRight />
            </button>
            <button className="link" onClick={() => go('/library')}>
              Открыть библиотеку
            </button>
          </>
        ) : (
          <>
            <h1>{order.status === 'cancelled' ? 'Заказ отменён' : 'Ошибка оплаты'}</h1>
            <button className="primary" onClick={() => go('/')}>
              Вернуться в каталог
            </button>
          </>
        )}
      </div>
    </section>
  )
}
