import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Library, Search, X } from 'lucide-react'
import { api, clock, Cover, levels, type Schema, type Score } from '../shared'
import type { Actions } from '../Catalog'
import { PlayButton } from '../Playback'
import { demoId } from '../collections'
import { cycles } from '../cycles'
import { headlines as stories } from '../journal/previews'
import { authorsOf, portraits, profiles, type Profile } from './profiles'
import './composers.css'

type Go = (path: string) => void
const featured = portraits.map((key) => profiles.find((p) => p.key === key)!)
const notebook = cycles.find((c) => c.key === 'anna-magdalena')!
const notebookIds = notebook.editions.map(demoId)
export const profileFor = (key: string | null) => profiles.find((p) => p.key === key)
const profileURL = (p: Profile) => '/?composer=' + p.key

function Link({
  href,
  go,
  children,
  className,
  returnKey = href,
}: {
  href: string
  go: Go
  children: ReactNode
  className?: string
  returnKey?: string
}) {
  return (
    <a
      className={className}
      href={href}
      data-gallery-link={returnKey}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        // The browser attempts scroll restoration before the score grid is back.
        const keyboard = event.detail === 0 && !event.currentTarget.closest('dialog')
        history.replaceState(
          { ...history.state, galleryY: window.scrollY, galleryFocus: keyboard ? returnKey : null },
          '',
        )
        go(href)
      }}
    >
      {children}
    </a>
  )
}

function focusGalleryLink(key: unknown) {
  // A slow response must not steal focus from someone already using the page.
  if (typeof key !== 'string' || document.activeElement !== document.body) return
  const link = document.querySelector<HTMLAnchorElement>('a[data-gallery-link="' + CSS.escape(key) + '"]')
  link?.focus({ preventScroll: true })
}

export function useGalleryReturn(ready: boolean) {
  useLayoutEffect(() => {
    if (!ready || typeof history.state?.galleryY !== 'number') return
    const { galleryY, galleryFocus, ...state } = history.state
    history.replaceState(state, '')
    window.scrollTo(0, galleryY)
    focusGalleryLink(galleryFocus)
  }, [ready])
}

export function Credit({ score, go, current }: { score: Score; go: Go; current?: Profile }) {
  const authors = authorsOf(score)
  if (!authors.length) return <>{score.composer}</>
  return (
    <>
      {authors.map((author, i) => (
        <Fragment key={author.key}>
          {i > 0 && ' и '}
          {author === current ? (
            author.name
          ) : (
            <Link
              go={go}
              href={profileURL(author)}
              className="author-link"
              returnKey={score.id + ':' + author.key}
            >
              {author.name}
            </Link>
          )}
        </Fragment>
      ))}
    </>
  )
}

function Portrait({ author }: { author: Profile }) {
  const i = portraits.indexOf(author.key)
  if (i < 0)
    return (
      <span aria-hidden="true" className="composer-print">
        <Cover n={author.cover} />
      </span>
    )
  return (
    <span aria-hidden="true" className="composer-portrait">
      <span style={{ backgroundPosition: (i % 3) * 50 + '% ' + (i < 3 ? 0 : 100) + '%' }} />
    </span>
  )
}

function workCount(n: number) {
  const end = n % 10
  return (
    n +
    ' ' +
    (n % 100 >= 11 && n % 100 <= 14 ? 'пьес' : end === 1 ? 'пьеса' : end >= 2 && end <= 4 ? 'пьесы' : 'пьес')
  )
}

// Request only public editions. Count a piece once per author even if this
// edition belongs to a co-author or another level is also in the response.
function usePublicWorks(full: boolean, visible: boolean) {
  const [counts, setCounts] = useState<Map<Profile, number>>()
  const [hasNotebook, setHasNotebook] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    const { signal } = controller
    const authorIds = (full ? profiles : featured).flatMap((p) => p.editions.map(demoId))
    const ids = [...new Set(full ? authorIds.concat(notebookIds) : authorIds)]
    async function load() {
      const authorWorks = new Map<Profile, Set<string>>()
      const anonymous = new Set<string>()
      for (let i = 0; i < ids.length; i += 100) {
        const { items } = await api<Schema['Catalog']>(
          '/scores?limit=100&ids=' + ids.slice(i, i + 100).join(','),
          { signal },
        )
        for (const score of items) {
          if (score.composer === 'Неизвестный автор') anonymous.add(score.id)
          for (const author of authorsOf(score)) {
            const works = authorWorks.get(author) ?? new Set<string>()
            works.add(score.arrangements?.[0]?.id ?? score.id)
            authorWorks.set(author, works)
          }
        }
      }
      if (signal.aborted) return
      setHasNotebook(full && notebookIds.every((id) => anonymous.has(id)))
      setCounts(new Map([...authorWorks].map(([author, works]) => [author, works.size])))
    }
    void load().catch(() => {
      if (!signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [visible, full, attempt])
  return {
    counts,
    hasNotebook,
    failed,
    reload: () => {
      setFailed(false)
      retry((n) => n + 1)
    },
  }
}

const normalizeName = (s: string) =>
  s
    .toLowerCase()
    // Fold accents for Latin names only. Recompose Cyrillic й and ё first.
    .normalize('NFD')
    .replace(/([a-z])\p{M}+/gu, '$1')
    .normalize('NFC')
    .replaceAll('ё', 'е')
    .replace(/[^a-zа-я0-9]+/g, ' ')
    .trim()
const surname = (p: Profile) => p.name.split(' (')[0].split(' ').at(-1)!
const spellings: Record<string, string> = {
  petzold: 'Christian Pezold Пецольд',
  handel: 'Georg Friedrich George Frideric Haendel',
  czerny: 'Carl Karl',
}

// The notebook is a source, never a composer. Only suggest its anonymous
// selection for a relevant empty search, with all ten editions still listed.
const notebookNames = [
  'аноним анонимный неизвестный неизвестные автор авторы композитор композиторы',
  'anonymous unknown composer author',
  'из нотная нотной тетрадь тетради анна анны магдалена магдалены магдалина магдалины бах',
  'notebook for anna magdalena bach',
].map((name) => name.split(' '))
function matchesNotebook(terms: string[]) {
  return (
    terms.some((term) => /^(анон|неиз|анн|магд|тет|anon|unkn|anna|magd|note)/.test(term)) &&
    notebookNames.some((words) => terms.every((term) => words.some((word) => word.startsWith(term))))
  )
}

export function Composers({ go, directory = false }: { go: Go; directory?: boolean }) {
  const shelf = useRef<HTMLElement>(null)
  const input = useRef<HTMLInputElement>(null)
  // The home shelf may finish loading after the main grid has restored scroll
  // and consumed the history entry. Keep its exact tile for this mount only.
  const [returnTile] = useState(
    () => !directory && featured.find((p) => profileURL(p) === history.state?.galleryFocus),
  )
  const [visible, show] = useState(directory || !!returnTile)
  const [query, search] = useState(() =>
    directory ? (new URLSearchParams(location.search).get('q') ?? '').slice(0, 100) : '',
  )
  const { counts, hasNotebook, failed, reload } = usePublicWorks(directory, visible)
  useGalleryReturn(directory && !!counts)
  useLayoutEffect(() => {
    if (returnTile && counts) focusGalleryLink(profileURL(returnTile))
  }, [returnTile, counts])
  useEffect(() => {
    if (directory || visible || !shelf.current) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) show(true)
      },
      { rootMargin: '500px' },
    )
    observer.observe(shelf.current)
    return () => observer.disconnect()
  }, [directory, visible])
  function filter(text: string) {
    search(text)
    const url = new URL(location.href)
    if (text.trim()) url.searchParams.set('q', text)
    else url.searchParams.delete('q')
    history.replaceState(history.state, '', url)
  }
  const terms = normalizeName(query).split(' ')
  const shown = directory
    ? profiles
        .filter((p) => {
          const names = normalizeName(p.name + ' ' + p.key + ' ' + (spellings[p.key] ?? ''))
          return counts?.has(p) && terms.every((t) => names.includes(t))
        })
        .sort((a, b) => surname(a).localeCompare(surname(b), 'ru'))
    : featured.filter((p) => counts?.has(p))
  if (!directory && (failed || (counts && !shown.length))) return null
  return (
    <section
      className={'wrap ' + (directory ? 'directory' : 'composer-shelf')}
      ref={shelf}
      aria-label="Композиторы"
    >
      {directory ? (
        <div className="directory-intro">
          <Link go={go} className="link" href="/">
            <ArrowLeft size={17} /> Все ноты
          </Link>
          <h1>Композиторы {counts && <span className="count">{shown.length}</span>}</h1>
          <div className="composer-search" role="search">
            <Search size={19} aria-hidden="true" />
            <input
              ref={input}
              aria-label="Найти композитора"
              type="search"
              value={query}
              maxLength={100}
              onChange={(e) => filter(e.target.value)}
              placeholder="Имя или фамилия"
            />
            {query && (
              <button
                type="button"
                className="icon"
                aria-label="Очистить имя"
                onClick={() => {
                  filter('')
                  input.current?.focus({ preventScroll: true })
                }}
              >
                <X />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="cycle-heading">
          <h2>Композиторы</h2>
          <Link go={go} href="/composers" className="link">
            Все авторы <ArrowRight size={17} />
          </Link>
        </div>
      )}
      {directory && failed ? (
        <div className="empty" role="alert">
          Не удалось загрузить список авторов.{' '}
          <button className="link" onClick={reload}>
            Повторить
          </button>
        </div>
      ) : directory && !counts ? (
        <div className="empty" role="status">
          Загружаем список авторов…
        </div>
      ) : directory && !shown.length && hasNotebook && matchesNotebook(terms) ? (
        <div className="composer-grid">
          <Link className="composer-tile" go={go} href={'/?collection=' + notebook.key}>
            <Cover n={notebook.cover} />
            <span>
              <small>Сборник · {workCount(notebook.editions.length)}</small>
              <b>{notebook.title}</b>
              <small>Авторство этих пьес не установлено.</small>
            </span>
          </Link>
        </div>
      ) : directory && !shown.length ? (
        <div className="empty">
          <p>По этому имени нет страниц авторов.</p>
          {query.trim() && (
            <Link go={go} href={'/?q=' + encodeURIComponent(query.trim())} className="secondary">
              Искать по всем нотам
            </Link>
          )}
        </div>
      ) : (
        <div className="composer-grid">
          {shown.map((p) => (
            <Link className="composer-tile" key={p.key} go={go} href={profileURL(p)}>
              {directory && !portraits.includes(p.key) ? <Cover n={p.cover} /> : <Portrait author={p} />}
              <span>
                <b>{p.name}</b>
                <small>{workCount(counts!.get(p)!)}</small>
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

export function ComposerHero({
  profile: p,
  items,
  go,
  actions,
  filtered,
}: {
  profile: Profile
  items?: Score[]
  go: Go
  actions: Actions
  filtered: boolean
}) {
  const pick = !filtered && items?.find((s) => s.id === demoId(p.pick))
  const ids = new Set(items?.map((s) => s.id))
  // A collection may feature other composers too. Only the works credited to
  // this author can be present in the current catalog response.
  const programs = filtered
    ? []
    : cycles.filter((c) => {
        const own = c.editions.filter((n) => p.editions.includes(n))
        return own.length > 0 && own.every((n) => ids.has(demoId(n)))
      })
  const story = stories.find((s) => '/journal/' + s.slug === p.journal)
  const studio = p.editions.every((n) => n <= 12)
  return (
    <div className="wrap">
      <div className="composer-trail">
        <Link go={go} href="/" className="link">
          <ArrowLeft size={16} /> Все ноты
        </Link>
        <Link go={go} href="/composers" className="link">
          Все авторы <ArrowRight size={16} />
        </Link>
      </div>
      <section className={'composer-hero' + (filtered ? ' concise' : '')} aria-label="Об авторе">
        <Portrait author={p} />
        <div className="composer-bio">
          {studio && <small>Демо-каталог · вымышленное имя</small>}
          <h1>{p.name}</h1>
          {pick && <p>{p.intro}</p>}
        </div>
        {pick && (
          <div className="composer-pick">
            <small>С чего начать</small>
            <div>
              <PlayButton s={pick} p={actions.p} />
              <button
                type="button"
                className="composer-choice"
                onClick={() => actions.open(pick)}
                aria-label={'Открыть ноты — ' + pick.title}
              >
                <strong>{pick.title}</strong>
                <span>
                  {levels[pick.level]} · {pick.owned ? '' : 'Превью '}
                  {clock(pick.owned ? pick.durationMs : pick.previewMs)}
                </span>
              </button>
            </div>
          </div>
        )}
      </section>
      {(programs.length > 0 || story) && !filtered && !!items?.length && (
        <div className="author-related">
          {programs.map((c) => (
            <Link go={go} key={c.key} href={'/?collection=' + c.key}>
              <Library size={16} />
              {c.title}
            </Link>
          ))}
          {story && (
            <Link go={go} href={p.journal!}>
              <BookOpen size={16} />
              {story.title}
            </Link>
          )}
        </div>
      )}
    </div>
  )
}
