import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { Technique } from './player/Technique'
import { createRoot } from 'react-dom/client'
import {
  CircleUserRound,
  Heart,
  LogOut,
  LibraryBig,
  ChevronDown,
  Music2,
  BookOpen,
  Files,
  UserRound,
  ReceiptText,
  Newspaper,
  MessageSquarePlus,
  BookOpenCheck,
  LayoutGrid,
} from 'lucide-react'
import { api, ApiError, post, type User, type Score, type Schema } from './shared'
import { entryIssue, ScoreEntryNotice, type EntryIssue } from './ScoreEntryNotice'
import type { CorrectionPlace } from './corrections/CorrectionControl'
import { Catalog, Favorite, FavoriteStatus } from './Catalog'
import { useFavorites } from './useFavorites'
import { QueueSheet, useQueue } from './Listening'
import { usePlayback, PlayerBar } from './Playback'
import { Auth, Checkout, Details, Modal, SalesNotice, useSalesStatus } from './Dialogs'
import { Orders } from './Orders'
import { connectsStory, journalTitle } from './journal/previews'
import { Study } from './study/Study'
import { Composers, profileFor } from './composers/Composers'
import '@fontsource-variable/manrope'
import '@fontsource/lora/latin-500.css'
import '@fontsource/lora/cyrillic-500.css'
import '@fontsource/lora/latin-600.css'
import '@fontsource/lora/cyrillic-600.css'
import './styles.css'
import './design.css'
import './discovery.css'
import './edition.css'

// Reload the entry point when a deployment has replaced the requested chunk.
function unavailable(section: string) {
  return {
    default: function SectionUnavailable() {
      return (
        <div className="empty" role="alert">
          <p>Не удалось загрузить {section}. Проверьте подключение и обновите страницу.</p>
          <button type="button" className="secondary" onClick={() => location.reload()}>
            Обновить страницу
          </button>
        </div>
      )
    },
  }
}

const Requests = lazy(() =>
  import('./Requests').then(
    ({ Requests }) => ({ default: Requests }),
    () => unavailable('заявки'),
  ),
)
const Studio = lazy(() =>
  import('./studio/Studio').then(
    ({ Studio }) => ({ default: Studio }),
    () => unavailable('кабинет'),
  ),
)
const Journal = lazy(() =>
  import('./journal/Journal').then(
    ({ Journal }) => ({ default: Journal }),
    () => unavailable('журнал'),
  ),
)

// A shared passage belongs exclusively to the edition named in the link.
function plainScoreURL() {
  const url = new URL(location.href)
  if (url.hash.startsWith('#exercise') || url.hash.startsWith('#lesson')) url.hash = ''
  return url
}

function linkedScore() {
  return location.pathname === '/' ||
    location.pathname === '/requests' ||
    location.pathname === '/favorites' ||
    location.pathname === '/library' ||
    location.pathname === '/practice' ||
    location.pathname === '/journal' ||
    location.pathname.startsWith('/journal/')
    ? new URLSearchParams(location.search).get('score')
    : null
}

function removeLinkedScore() {
  const url = plainScoreURL()
  url.searchParams.delete('score')
  const state = { ...history.state }
  delete state.fromCatalog
  delete state.technique
  delete state.matchVisit
  delete state.storyPlace
  history.replaceState(state, '', url)
}

type RequestDraft = { title: string; artist: string; level: number }
function App() {
  const [path, setPath] = useState(location.pathname)
  const journal = path === '/journal' || path.startsWith('/journal/')
  const storefront =
    path === '/composers' || path === '/' || path === '/favorites' || path === '/practice' || journal
  const sales = useSalesStatus(storefront || path === '/library' || path === '/requests')
  const [session, setUser] = useState<User | null>()
  const user = session ?? null
  const p = usePlayback(user?.id, session !== undefined)
  const [checking, setChecking] = useState(true)
  const [link, setLink] = useState(linkedScore)
  const technique: Technique | undefined = history.state?.technique
  const [unopened, setUnopened] = useState<EntryIssue>()
  const sessionRequest = useRef(new AbortController())
  const [login, setLogin] = useState('')
  const [detail, setDetail] = useState<Score>()
  const [initialPage, setInitialPage] = useState<number>()
  const [returnPlace, setReturnPlace] = useState<CorrectionPlace>()
  const [correction, setCorrection] = useState<Schema['Correction']>()
  const [account, setAccount] = useState(false)
  const [requested, setRequested] = useState<RequestDraft>()
  // Only an opaque marker enters browser history. The level and draft
  // belong to this particular visit to this account's private list.
  const [match, setMatch] = useState<{ visit: string; account: string; level: number }>()
  const pendingDraft = useRef<RequestDraft | undefined>(undefined)
  const wantedLevel =
    match && user?.id === match.account && history.state?.matchVisit === match.visit ? match.level : undefined
  const [error, setError] = useState('')
  const [epoch, refresh] = useState(0)
  // Score overlays share their underlying catalog entry. Back closes the
  // dialog without tearing down the results, keyboard focus or scroll position.
  const [mark, setMark] = useState(() => history.state?.entry ?? 0)
  const favorites = useFavorites(user, checking, path)
  const queue = useQueue(p, Boolean(detail || login || account || p.clipRange))
  const { likes, like } = favorites
  const { stop } = p
  useEffect(() => {
    if (!link || checking || login || account || ((path === '/library' || path === '/requests') && !user))
      return
    let current = true
    const id = link
    async function lookup() {
      if (!/^[a-zA-Z0-9-]{1,128}$/.test(id)) throw new ApiError(400, 'Invalid edition')
      const score = await api<Score>('/scores/' + id, {
        headers: { 'X-Piano-Account': user?.id ?? 'guest' },
      })
      if (score.id !== id) throw new Error('Unexpected edition')
      const trial: Technique | undefined = history.state?.technique
      if (
        trial?.source === id &&
        (score.price !== 0 ||
          !score.owned ||
          score.state !== 'published' ||
          score.durationMs !== trial.durationMs)
      ) {
        throw new ApiError(404, 'Free exercise unavailable')
      }
      if (path === '/requests' && score.state !== 'published') throw new ApiError(404, 'Unlisted edition')
      return score
    }
    void lookup()
      .then((s) => {
        if (!current) return
        stop()
        // Mount the reader and release inert in the same render. Its
        // keyboard target cannot take focus while the lookup is pending.
        setLink(null)
        setDetail(s)
      })
      .catch((error) => {
        if (!current) return
        setLink(null)
        setDetail(undefined)
        setError('')
        setUnopened(entryIssue(id, error))
      })
    return () => {
      current = false
    }
  }, [link, checking, login, account, user, path, stop])
  useEffect(() => {
    const composerName =
      path === '/' ? profileFor(new URLSearchParams(location.search).get('composer'))?.name : undefined
    document.title = detail
      ? detail.title + ' · ' + detail.composer + ' — Pianoforma'
      : path === '/composers'
        ? 'Композиторы — Pianoforma'
        : composerName
          ? composerName + ' — Ноты для фортепиано · Pianoforma'
          : path === '/practice'
            ? 'Мои занятия — Pianoforma'
            : journal
              ? journalTitle(path) + ' — Pianoforma'
              : 'Pianoforma — Ноты для фортепиано'
  }, [detail, journal, path, mark])
  const change = useCallback(
    (restore = false) => {
      setPath(location.pathname)
      setLink(linkedScore())
      setUnopened(undefined)
      setMark(history.state?.entry ?? 0)
      stop()
      setLogin('')
      setDetail(undefined)
      setInitialPage(undefined)
      setReturnPlace(undefined)
      setCorrection(undefined)
      setAccount(false)
      setRequested(location.pathname === '/requests' && !linkedScore() ? pendingDraft.current : undefined)
      pendingDraft.current = undefined
      if (location.pathname !== '/requests') setMatch(undefined)
      setError('')
      if (!restore) window.scrollTo(0, 0)
    },
    [stop],
  )
  function go(path: string) {
    if (!user && path === '/library') {
      setLogin('/library')
      return
    }
    if (unopened && linkedScore() === unopened.id) removeLinkedScore()
    if (
      (location.pathname === '/practice' || location.pathname === '/requests' || journal) &&
      path.startsWith(location.pathname + '?score=')
    ) {
      history.pushState({ ...history.state, fromCatalog: true }, '', path)
      change(true)
      return
    }
    if (location.pathname + location.search !== path) history.pushState({ entry: Date.now() }, '', path)
    change()
  }
  function readStory(target: string, page: number) {
    if (!detail || link || !detail.owned || detail.price || !connectsStory(target, detail.id))
      return go(target)
    // Keep filters, shared passages and the page on the reader's own entry.
    // Only the edition id follows the reader into the article, never into its URL.
    const url = new URL(location.href)
    if (!linkedScore()) url.searchParams.set('score', detail.id)
    history.replaceState({ ...history.state, storyPlace: { id: detail.id, page } }, '', url)
    history.pushState({ entry: Date.now(), storyFrom: detail.id }, '', target)
    change()
  }
  function tryTechnique(trial: Technique) {
    if (!detail || detail.owned || link) return
    const url = plainScoreURL()
    // A favorite may have opened as a local overlay without a URL. Record
    // the exact paid edition before taking the reader to the free exercise.
    if (!linkedScore()) {
      url.searchParams.set('score', detail.id)
      history.replaceState(history.state, '', url)
    }
    url.searchParams.set('score', trial.source)
    url.hash = trial.hash
    history.pushState({ ...history.state, fromCatalog: true, technique: trial }, '', url)
    change(true)
  }
  function fromRequests(target: string, level?: number) {
    go(target)
    if (level && user && target.startsWith('/requests?score=')) {
      const visit = crypto.getRandomValues(new Uint32Array(4)).join('-')
      history.replaceState({ ...history.state, matchVisit: visit }, '', location.href)
      setMatch({ visit, account: user.id, level })
    }
  }
  function suggest(draft: RequestDraft) {
    if (user && path === '/requests' && linkedScore()) {
      pendingDraft.current = draft
      p.stop()
      if (history.state?.matchVisit && history.state?.fromCatalog) {
        history.go(technique ? -2 : -1)
      } else {
        removeLinkedScore()
        change(true)
      }
      return
    }
    if (user) go('/requests')
    else {
      p.stop()
      setLogin('/requests')
    }
    setRequested(draft)
  }
  useEffect(() => {
    const back = () => change(true)
    window.addEventListener('popstate', back)
    const { signal } = sessionRequest.current
    api<User | null>('/me', { signal })
      .then((u) => {
        if (!signal.aborted) setUser(u)
      })
      .catch((e) => {
        if (!signal.aborted) setError(e.message)
      })
      .finally(() => setChecking(false))
    return () => window.removeEventListener('popstate', back)
  }, [change])
  useEffect(() => {
    if (checking || login) return
    let controller: AbortController | undefined
    async function checkSession() {
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      try {
        const actual = await api<User | null>('/me', { signal })
        if (signal.aborted) return
        if (actual?.id === user?.id && actual?.role === user?.role) {
          if (session === undefined) setUser(actual)
          return
        }
        // Another tab logged out, changed account, or lost its staff session.
        history.replaceState({ entry: Date.now() }, '', '/')
        change()
        setUser(actual)
        refresh((n) => n + 1)
      } catch {
        // A transient network failure does not alter account state.
      }
    }
    window.addEventListener('focus', checkSession)
    return () => {
      controller?.abort()
      window.removeEventListener('focus', checkSession)
    }
  }, [checking, login, user, session, change])
  const staff = user?.role === 'seller' || user?.role === 'moderator'
  const studio = user?.role === 'seller' ? '/studio' : '/moderation'
  const staffLabel = user?.role === 'seller' ? 'Кабинет продавца' : 'Модерация'
  const restricted =
    path === '/library' ||
    path === '/orders' ||
    path === '/requests' ||
    path.startsWith('/checkout/') ||
    path === '/studio' ||
    path === '/moderation'
  const authOnly = restricted && !user && !checking
  function retryEntry() {
    if (!unopened || (linkedScore() && linkedScore() !== unopened.id)) return
    setUnopened(undefined)
    setLink(unopened.id)
  }
  function signedIn(u: User) {
    sessionRequest.current.abort()
    // Drop the guest's cached preview before the new account can play this edition.
    p.stop()
    const target = login
    setUser(u)
    setLogin('')
    refresh((n) => n + 1)
    if (target === '/requests') {
      go(target)
      setRequested(requested)
    } else if (target === '/library') {
      history.pushState({}, '', target)
      change()
    } else if (target === 'report' && detail) {
      // Re-read this exact edition as the new reader before showing the form.
      setLink(detail.id)
      setDetail(undefined)
    } else if (target === 'buy' && detail) {
      setLink(detail.id)
    } else if (target === 'header' && unopened?.kind === 'missing' && linkedScore() === unopened.id) {
      // Re-read the exact edition, including purchases that left the catalog.
      retryEntry()
    }
  }
  async function logout() {
    try {
      await post('/logout', {})
      setUser(null)
      go('/')
      refresh((n) => n + 1)
    } catch (e) {
      setAccount(false)
      setError((e as Error).message)
    }
  }
  function open(s: Score, page?: number, positionMs?: number, issue?: Schema['Correction']) {
    if (issue && issue.scoreId !== s.id) return
    if (positionMs !== undefined) p.startAt(s, positionMs)
    else if (!p.current(s) || issue || p.clipRange) p.stop()
    setCorrection(issue)
    setReturnPlace(undefined)
    setInitialPage(page)
    setLink(null)
    setUnopened(undefined)
    setError('')
    // Closing a new score must not replay a failed link underneath it.
    const shareable =
      (path === '/' || path === '/practice' || path === '/favorites' || journal) && s.state === 'published'
    const replace = unopened && shareable && history.state?.fromCatalog
    if (unopened && !replace && linkedScore() === unopened.id) removeLinkedScore()
    if (shareable) {
      const url = plainScoreURL()
      url.searchParams.set('score', s.id)
      const state = { ...history.state, fromCatalog: true }
      delete state.technique
      delete state.matchVisit
      delete state.storyPlace
      if (replace) history.replaceState(state, '', url)
      else history.pushState(state, '', url)
    }
    setDetail(s)
  }
  function choose(id: string) {
    if (!detail?.arrangements?.some((a) => a.id === id)) return
    p.stop()
    setCorrection(undefined)
    setReturnPlace(undefined)
    setInitialPage(undefined)
    if (linkedScore()) {
      const url = plainScoreURL()
      url.searchParams.set('score', id)
      const state = { ...history.state }
      delete state.storyPlace
      history.replaceState(state, '', url)
    }
    setError('')
    setLink(id)
  }
  function closeScore() {
    // Keep the overlay mounted until popstate. In particular, closing a
    // trial goes back to the paid edition, not to the underlying list.
    if (linkedScore() && history.state?.fromCatalog) {
      if (!unopened) p.stop()
      history.back()
      return
    }
    setLink(null)
    setUnopened(undefined)
    // A listener can already be playing another piece below the notice.
    if (!unopened) p.stop()
    setDetail(undefined)
    setReturnPlace(undefined)
    setCorrection(undefined)
    setInitialPage(undefined)
    if (linkedScore()) removeLinkedScore()
  }
  const actions = { p, likes, like, open, favorites, queue, suggest }
  return (
    <>
      <header>
        <div className="wrap top">
          <a
            className="brand"
            href="/"
            onClick={(e) => {
              e.preventDefault()
              go('/')
            }}
          >
            <span className="logomark" aria-hidden="true" />
            Pianoforma
          </a>
          <nav aria-label="Разделы">
            <button
              aria-current={path === '/' || path === '/composers' ? 'page' : undefined}
              onClick={() => go('/')}
            >
              <LayoutGrid className="nav-grid" /> Каталог
            </button>
            <button
              aria-current={path === '/favorites' ? 'page' : undefined}
              onClick={() => go('/favorites')}
            >
              <Heart /> Избранное{likes.length > 0 && <small>{likes.length}</small>}
            </button>
            <button aria-current={path === '/library' ? 'page' : undefined} onClick={() => go('/library')}>
              <LibraryBig /> Библиотека
            </button>
            <button aria-current={path === '/practice' ? 'page' : undefined} onClick={() => go('/practice')}>
              <BookOpenCheck /> Занятия
            </button>
            <button aria-current={journal ? 'page' : undefined} onClick={() => go('/journal')}>
              <Newspaper /> Журнал
            </button>
          </nav>
          {user ? (
            <button className="secondary account" onClick={() => setAccount(true)}>
              <CircleUserRound />
              <span>{user.name}</span>
              <ChevronDown />
            </button>
          ) : (
            <button className="primary signin" disabled={checking} onClick={() => setLogin('header')}>
              <UserRound />
              Войти
            </button>
          )}
        </div>
      </header>
      {error && (
        <div className="wrap error" role="alert">
          {error}
        </div>
      )}
      {unopened && (
        <ScoreEntryNotice
          issue={unopened}
          fromRequests={path === '/requests' && !technique}
          fromTechnique={technique?.source === unopened.id && technique.hash === location.hash}
          guest={!user}
          retry={retryEntry}
          signIn={() => setLogin('header')}
          close={closeScore}
        />
      )}
      <main>
        {!detail && !queue.visible && (
          <div className="wrap">
            <FavoriteStatus actions={actions} />
          </div>
        )}
        {storefront && sales.notice && (
          <div className="wrap">
            <SalesNotice sales={sales} />
          </div>
        )}
        {(restricted || path === '/favorites' || path === '/practice') && checking ? (
          <div className="empty">Проверяем вход…</div>
        ) : authOnly ? null : path === '/' || path === '/favorites' || path === '/library' ? (
          <Catalog
            key={path + mark}
            mode={path}
            checking={checking}
            epoch={epoch + ':' + (user?.id ?? '')}
            actions={actions}
            go={go}
            home={() => go('/')}
            orders={() => go('/orders')}
          />
        ) : path === '/composers' ? (
          <Composers directory go={go} />
        ) : path === '/practice' ? (
          <Study key={user?.id ?? 'guest'} actions={actions} go={go} />
        ) : journal ? (
          <Suspense
            fallback={
              <div className="empty" role="status">
                Открываем журнал…
              </div>
            }
          >
            <Journal key={path + epoch + (user?.id ?? '')} path={path} actions={actions} go={go} />
          </Suspense>
        ) : path === '/orders' && user ? (
          <Orders go={go} />
        ) : path === '/requests' && user ? (
          <Suspense
            fallback={
              <div className="empty" role="status">
                Открываем заявки…
              </div>
            }
          >
            {unopened?.kind !== 'session' && (
              <Requests
                key={user.id}
                go={fromRequests}
                initial={requested}
                user={user}
                viewing={Boolean(link || detail || unopened)}
              />
            )}
          </Suspense>
        ) : path.startsWith('/checkout/') && user ? (
          <Checkout id={path.slice(10)} go={go} />
        ) : path === studio && staff && user ? (
          <Suspense
            fallback={
              <div className="empty" role="status">
                Открываем кабинет…
              </div>
            }
          >
            <Studio user={user} openScore={open} />
          </Suspense>
        ) : (
          <div className="empty">
            <h1>Раздел недоступен</h1>
            <button className="primary" onClick={() => go('/')}>
              В каталог
            </button>
          </div>
        )}
      </main>
      <footer>
        <div className="wrap">
          <span>
            <Music2 /> Pianoforma
          </span>
          <a href="/piano/credits.txt" target="_blank" rel="noreferrer">
            Рояль · Salamander Grand Piano
          </a>
          <span>Демо-режим · Оплата без списаний</span>
        </div>
      </footer>
      {authOnly || login ? (
        <Modal
          title="Аккаунт"
          close={() => {
            if (authOnly) go('/')
            else {
              setReturnPlace(undefined)
              setLogin('')
            }
          }}
        >
          <Auth
            done={signedIn}
            requesting={login === '/requests' || path === '/requests'}
            reporting={login === 'report'}
          />
        </Modal>
      ) : account && user ? (
        <Modal title="Аккаунт" close={() => setAccount(false)}>
          <div className="accountMenu">
            <h2>{user.name}</h2>
            <span className="muted">{user.email}</span>
            {staff && (
              <button className="primary" onClick={() => go(studio)}>
                <Files />
                {staffLabel}
              </button>
            )}
            <button className="secondary" onClick={() => go('/library')}>
              <BookOpen />
              Моя библиотека
            </button>
            <button className="secondary" onClick={() => go('/orders')}>
              <ReceiptText />
              Мои заказы
            </button>
            <button className="secondary" onClick={() => go('/requests')}>
              <MessageSquarePlus />
              Мои заявки
            </button>
            <button className="link" onClick={logout}>
              <LogOut /> Выйти
            </button>
          </div>
        </Modal>
      ) : detail ? (
        <Modal wide title={detail.title} close={closeScore}>
          {link && (
            <p className="muted" role="status">
              Обновляем доступ к пьесе…
            </p>
          )}
          <div inert={Boolean(link)}>
            <Details
              pending={Boolean(link)}
              wantedLevel={technique ? undefined : wantedLevel}
              techniqueOrigin={technique?.title}
              tryTechnique={tryTechnique}
              technique={
                technique?.source === detail.id && technique.hash === location.hash ? technique : undefined
              }
              studio={path === '/studio' || path === '/moderation'}
              s={detail}
              initialPage={initialPage}
              correction={correction}
              feedback={{
                resume: user && returnPlace?.scoreId === detail.id ? returnPlace : undefined,
                onResume: () => setReturnPlace(undefined),
                onSignIn: (place) => {
                  if (place.scoreId !== detail.id) return
                  p.stop()
                  setInitialPage(place.page)
                  setReturnPlace(place)
                  setLogin('report')
                },
              }}
              choose={choose}
              browse={go}
              readStory={readStory}
              actions={actions}
              user={user}
              sales={sales}
              buy={(o, exerciseHash) => go(o.paymentUrl + exerciseHash)}
              signIn={() => {
                p.stop()
                setLogin('buy')
              }}
            />
          </div>
        </Modal>
      ) : link ? (
        <Modal title="Открываем пьесу" close={closeScore}>
          <p role="status">Открываем пьесу…</p>
        </Modal>
      ) : null}
      {!detail && !login && !account && <QueueSheet actions={actions} />}
      {p.track && !detail && !p.clipRange && (
        <PlayerBar
          p={p}
          score={p.track}
          queue={queue}
          open={open}
          favorite={<Favorite s={p.track} actions={actions} compact />}
        />
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
