import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Heart,
  BookOpen,
  LayoutGrid,
  List,
  Search,
  SlidersHorizontal,
  X,
  Music2,
  FileMusic,
  Headphones,
  History,
  ReceiptText,
} from 'lucide-react'
import { api, Cover, levels, price, clock, type Score, type Schema } from './shared'
import { PlayButton, type Playback } from './Playback'
import { GallerySample } from './GallerySample'
import { genres, genreGroups, isGenre, cues, type Genre } from './genres'
import { ResumePractice } from './player/PracticePanel'
import { StudyShortcut, StudyProgress } from './study/Study'
import { CollectionReading } from './journal/CollectionReading'
import { JournalShelf } from './journal/JournalShelf'
import { CollectionShelf, CollectionHero, PlaySelection, type Queue } from './Listening'
import { collections, demoId } from './collections'
import { cycles } from './cycles'
import { commonCycle, CycleMatch, CycleShelf, inProgramOrder } from './CycleShelf'
import { Modal } from './Dialogs'
import { InstrumentFilter, KeysButton } from './instrument/Keyboard'
import { keyCode, keyCount, readKeys, rememberKeys, spanLabel } from './instrument/keyboard'
import type { useFavorites } from './useFavorites'
import { TonalityButton, TonalityFilter } from './tonality/TonalityFilter'
import { keyName, readTonality } from './tonality/keys'
import { LengthButton, LengthFilter, type LengthLimits } from './length/LengthFilter'
import { GenrePairs } from './GenrePairs'
import { GenreQuery } from './GenreQuery'
import { MinuetComparison } from './MinuetComparison'
import { FirstPiece } from './firstPiece/FirstPiece'
import { ComposerHero, Composers, Credit, profileFor, useGalleryReturn } from './composers/Composers'
import type { Profile } from './composers/profiles'
import './duration.css'

const Recent = lazy(() =>
  import('./recent/Recent').catch(() => ({
    default: () => <p role="alert">Не удалось открыть историю. Обновите страницу для повтора.</p>,
  })),
)

const GalleryLevels = lazy(() =>
  import('./instrument/GalleryLevels').catch(() => ({
    default: () => <p role="alert">Не удалось открыть сравнение. Обновите страницу для повтора.</p>,
  })),
)

const MoodPicker = lazy(() =>
  import('./mood/MoodPicker').catch(() => ({
    default: () => (
      <p role="alert">Не удалось загрузить подбор по настроению. Обновите страницу для повтора.</p>
    ),
  })),
)

const Program = lazy(() =>
  import('./recital/Program').catch(() => ({
    default: () => (
      <p role="alert">Не удалось загрузить подбор второй пьесы. Обновите страницу для повтора.</p>
    ),
  })),
)

export interface Actions {
  p: Playback
  queue: Queue
  favorites: ReturnType<typeof useFavorites>
  likes: string[]
  like: (s: Score) => void
  open: (s: Score, page?: number) => void
  suggest: (draft: { title: string; artist: string; level: number }) => void
}

export function FavoriteStatus({ actions }: { actions: Actions }) {
  const { error, notice, retry, busy } = actions.favorites
  if (error)
    return (
      <div className="feedback-message error" role="alert">
        <span>{error}</span>
        <button className="link" disabled={busy} onClick={retry}>
          Повторить
        </button>
      </div>
    )
  return notice ? (
    <div className="feedback-message" role="status">
      {notice}
    </div>
  ) : null
}

export function Favorite({ s, actions, compact }: { s: Score; actions: Actions; compact?: boolean }) {
  if (s.state !== 'published' && s.state !== 'unlisted') return null
  const saved = actions.likes.includes(s.id)
  return (
    <button
      type="button"
      className={'favorite icon' + (saved ? ' saved' : '')}
      disabled={actions.favorites.busy}
      aria-pressed={saved}
      aria-label={
        (saved ? 'Убрать из избранного' : 'В избранное') + (compact ? ' в плеере' : ' — ' + s.title)
      }
      onClick={() => actions.like(s)}
    >
      <Heart fill={saved ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Difficulty({ level }: { level: number }) {
  return (
    <span className={'level l' + level}>
      <span className="bars" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {levels[level]}
    </span>
  )
}
function CardTime({ label, ms, compact }: { label: string; ms: number; compact?: boolean }) {
  const seconds = Math.floor(ms / 1000)
  const spoken = (seconds >= 60 ? Math.floor(seconds / 60) + ' мин ' : '') + (seconds % 60) + ' с'
  return (
    <time className="score-time" dateTime={'PT' + seconds + 'S'}>
      <span className="spoken-time">{label + ' — ' + spoken}</span>
      <span aria-hidden="true">
        {!compact && label + ' '}
        {clock(ms)}
      </span>
    </time>
  )
}

function Card({
  compare,
  s,
  actions,
  grid,
  go,
  profile,
}: {
  s: Score
  actions: Actions
  grid: boolean
  compare: (score: Score) => void
  go: (path: string) => void
  profile?: Profile
}) {
  const variants = s.state === 'published' && s.arrangements && s.arrangements.length > 1 && (
    <button
      type="button"
      className="variants-badge"
      aria-haspopup="dialog"
      aria-label={'Сравнить уровни — ' + s.title}
      onClick={() => compare(s)}
    >
      {s.arrangements.length} уровня <ChevronDown size={14} aria-hidden />
    </button>
  )
  const excerpt = s.excerpt
  const current = actions.p.current(s)
  const preview = !s.owned && <CardTime label="Превью" ms={s.previewMs} />
  const recording = (
    <CardTime
      label={excerpt ? 'Фрагмент' : s.owned ? 'Запись' : 'Целиком'}
      ms={s.durationMs}
      compact={s.owned && !excerpt}
    />
  )
  return (
    <article className="score" data-free={s.price === 0} data-playing={current && actions.p.playing}>
      <div className="cover">
        {current && s.state === 'published' && !s.owned && s.price > 0 ? (
          <GallerySample score={s} playing={actions.p.status === 'playing'} />
        ) : (
          <Cover n={s.cover} />
        )}
        {grid && variants}
        <Favorite s={s} actions={actions} />
        <PlayButton s={s} p={actions.p} />
        {grid && <span className="duration">{preview || recording}</span>}
      </div>
      <div className="info">
        <h3>
          <button className="title" onClick={() => actions.open(s)} title={s.title}>
            {s.title}
          </button>
        </h3>
        <span className="composer">
          {excerpt && !s.owned && <strong>Учебный фрагмент · </strong>}
          <Credit score={s} go={go} current={profile} />
        </span>
        <div className="properties">
          <Difficulty level={s.level} />
          {!grid && variants}
          <span className="pages">
            <FileMusic size={15} />
            {s.pages} стр.
          </span>
          {!grid && (
            <span className="score-times">
              {preview}
              {recording}
            </span>
          )}
        </div>
        <div className="cardprice">
          {s.owned ? (
            <span className="owned">
              <BookOpen size={16} /> {s.price === 0 ? 'Бесплатно' : 'Доступно'}
            </span>
          ) : (
            <>
              {price(s.price)}
              {grid && recording}
            </>
          )}
        </div>
      </div>
    </article>
  )
}

type Result = Schema['Catalog']
// Only advertise selections available in the current storefront.
function CatalogIntro({ go, latest }: { go: (path: string) => void; latest: boolean }) {
  const [free, setFree] = useState(false)
  const [variants, setVariants] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    function probe(query: string, show: (found: boolean) => void) {
      void api<Result>('/scores?' + query + '&limit=1', { signal })
        .then((result) => {
          if (!signal.aborted) show(result.total > 0)
        })
        .catch(() => {
          /* The ordinary catalog stays usable without these shortcuts. */
        })
    }
    probe('maxPrice=0', setFree)
    probe('arranged=true', setVariants)
    return () => controller.abort()
  }, [])
  function shortcut(path: string, title: string, compact?: string) {
    return (
      <a
        className="link"
        aria-label={title}
        aria-current={path === '/?sort=new' && latest ? 'page' : undefined}
        href={path}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
          event.preventDefault()
          go(path)
        }}
      >
        {compact ? (
          <>
            <span className="full-label">{title}</span>
            <span className="short-label">{compact}</span>
          </>
        ) : (
          title
        )}
      </a>
    )
  }
  if (!free && !variants) return <p>Слушайте фрагменты и выбирайте ноты в PDF и MIDI</p>
  return (
    <p className="catalog-shortcuts">
      {free && shortcut('/?maxPrice=0', 'Бесплатная классика', 'Бесплатно')}
      {variants && shortcut('/?arranged=true', 'Пьесы по уровням', 'По уровням')}
      {shortcut('/?sort=new', 'Новинки')}
    </p>
  )
}

function readLength(params: URLSearchParams): LengthLimits {
  const limits: LengthLimits = {}
  for (const name of ['maxPages', 'maxDuration'] as const) {
    const raw = params.get(name) ?? ''
    const max = name === 'maxPages' ? 500 : 900
    if (/^\d+$/.test(raw) && Number(raw) > 0 && Number(raw) <= max) limits[name] = Number(raw)
  }
  if (params.get('complete') === 'true') limits.complete = true
  return limits
}

export function Catalog({
  mode,
  checking,
  actions,
  epoch,
  home,
  go,
  orders,
}: {
  mode: string
  checking: boolean
  actions: Actions
  epoch: string
  home: () => void
  go: (path: string) => void
  orders: () => void
}) {
  const catalog = mode === '/'
  const library = mode === '/library'
  const [initial] = useState(() => new URLSearchParams(location.search))
  const collection = catalog
    ? [...collections, ...cycles].find((c) => c.key === initial.get('collection'))
    : undefined
  const profile = catalog && !collection ? profileFor(initial.get('composer')) : undefined
  // The full published repertoire of a curated author fits on one page.
  const pageSize = collection?.editions.length ?? profile?.editions.length ?? 12
  const [query, setQuery] = useState(
    catalog && !collection && !profile ? (initial.get('q') || '').slice(0, 200) : '',
  )
  const [q, setQ] = useState(query.trim())
  const [level, setLevel] = useState(
    catalog && /^[123]$/.test(initial.get('level') || '') ? initial.get('level')! : '',
  )
  const [instrument, setInstrument] = useState(() => (catalog ? readKeys(initial.get('keys')) : undefined))
  const [picking, setPicking] = useState(false)
  const keys = instrument ? keyCode(instrument) : ''
  const [arranged, setArranged] = useState(catalog && initial.get('arranged') === 'true')
  const filterTag = initial.get('genre') || ''
  const [genre, setGenre] = useState<Genre | ''>(catalog && isGenre(filterTag) ? filterTag : '')
  const secondary = initial.get('withGenre') ?? ''
  const [withGenre, setSecond] = useState<Genre | ''>(
    genre && secondary !== genre && isGenre(secondary) ? secondary : '',
  )
  const [length, setLength] = useState<LengthLimits>(() => (catalog ? readLength(initial) : {}))
  const [tonality, setTonality] = useState(() => (catalog ? readTonality(initial) : ''))
  const [comparison, compare] = useState<{ score: Score; epoch: string }>()
  const [historyEpoch, showHistory] = useState<string>()
  const [moodOpen, showMood] = useState(false)
  const [choosingKey, showKeys] = useState(false)
  const [lengthOpen, showLength] = useState(false)
  const hasLength = Boolean(length.maxPages || length.maxDuration || length.complete)
  const [maxPrice, setMax] = useState(
    catalog && prices.some((n) => String(n) === initial.get('maxPrice')) ? initial.get('maxPrice')! : '',
  )
  const defaultSort = collection ? 'selection' : 'popular'
  const [sort, setSort] = useState(
    initial.get('sort') && Object.hasOwn(sorts, initial.get('sort')!) ? initial.get('sort')! : defaultSort,
  )
  const [page, setPage] = useState(
    catalog && !collection && !profile && /^[1-9][0-9]{0,5}$/.test(initial.get('page') || '')
      ? Number(initial.get('page'))
      : 1,
  )
  const [grid, setGrid] = useState(initial.get('view') !== 'list')
  const memberList = mode === '/favorites' ? actions.favorites.items : undefined
  const synced = memberList !== undefined
  // Keep the search and page in the history entry under a score dialog.
  useEffect(() => {
    const url = new URL(location.href)
    if (url.pathname !== mode) return
    const values: Record<string, string> = { view: grid ? '' : 'list' }
    if (catalog)
      Object.assign(values, {
        keys,
        tonality,
        composer: profile?.key ?? '',
        withGenre,
        maxPages: String(length.maxPages ?? ''),
        maxDuration: String(length.maxDuration ?? ''),
        complete: length.complete ? 'true' : '',
        arranged: arranged ? 'true' : '',
        q,
        genre,
        level,
        maxPrice,
        sort: sort === defaultSort ? '' : sort,
        page: page > 1 ? String(page) : '',
      })
    for (const [name, value] of Object.entries(values)) {
      if (value) url.searchParams.set(name, value)
      else url.searchParams.delete(name)
    }
    if (url.href !== location.href) history.replaceState(history.state, '', url)
  }, [
    mode,
    catalog,
    q,
    keys,
    tonality,
    arranged,
    genre,
    withGenre,
    length,
    profile,
    level,
    maxPrice,
    sort,
    page,
    defaultSort,
    grid,
  ])
  const [wide, setWide] = useState(window.innerWidth >= 1024)
  useEffect(() => {
    const query = window.matchMedia('(min-width:1024px)')
    const changed = () => setWide(query.matches)
    changed()
    query.addEventListener('change', changed)
    return () => query.removeEventListener('change', changed)
  }, [])
  // Do not expose a guest preview or old account controls during a session refresh.
  const [snapshot, setSnapshot] = useState<{
    epoch: string
    ids: string
    genre: Genre | ''
    result: Result
  }>()
  const data = memberList
    ? { items: memberList, total: memberList.length }
    : snapshot?.epoch === epoch
      ? snapshot.result
      : undefined
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const results = useRef<HTMLDivElement>(null)
  const ids = mode === '/favorites' && !synced ? actions.likes.join(',') : ''
  const unavailable =
    ids && snapshot?.ids === ids && data && !loading && !err ? actions.likes.length - data.items.length : 0
  const filters = Boolean(q || arranged || genre || level || maxPrice || keys || tonality || hasLength)
  useGalleryReturn(!loading && !!data)
  function filterButton(label: string, remove: () => void) {
    return (
      <button
        type="button"
        className="remove-filter"
        aria-label={'Убрать фильтр — ' + label}
        onClick={() => {
          remove()
          setPage(1)
        }}
      >
        <span>{label}</span> <X size={14} />
      </button>
    )
  }
  const clear = () => {
    setQuery('')
    setQ('')
    setGenre('')
    setSecond('')
    setLength({})
    setTonality('')
    setArranged(false)
    setInstrument(undefined)
    setLevel('')
    setMax('')
    setPage(1)
  }
  useEffect(() => {
    if (query.trim() === q) return
    const timer = setTimeout(() => {
      setQ(query.trim())
      setPage(1)
    }, 260)
    return () => clearTimeout(timer)
  }, [query, q])
  // The listening picker and the gallery share the same search constraints.
  const catalogQuery = useMemo(() => {
    if (!catalog) return ''
    const params = new URLSearchParams({
      q,
      genre,
      level,
      maxPrice,
      sort,
      page: String(page),
      limit: String(pageSize),
    })
    params.set('tonalityFacets', 'true')
    if (tonality) params.set('tonality', tonality)
    if (genre) params.set('facets', 'true')
    if (withGenre) params.set('withGenre', withGenre)
    if (profile) params.set('composer', profile.key)
    if (length.maxPages) params.set('maxPages', String(length.maxPages))
    if (length.maxDuration) params.set('maxDuration', String(length.maxDuration))
    if (length.complete) params.set('complete', 'true')
    if (keys) params.set('keys', keys)
    if (arranged) params.set('arranged', 'true')
    if (collection) params.set('ids', collection.editions.map(demoId).join(','))
    return params.toString()
  }, [
    catalog,
    collection,
    q,
    genre,
    withGenre,
    level,
    maxPrice,
    sort,
    page,
    pageSize,
    tonality,
    profile,
    length,
    keys,
    arranged,
  ])
  useEffect(() => {
    if (synced) {
      setLoading(false)
      setErr('')
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setErr('')
    async function fetchScores() {
      if (catalog) {
        return api<Result>('/scores?' + catalogQuery, { signal })
      }
      if (library) {
        const items = await api<Score[]>('/library', { signal })
        return { items, total: items.length }
      }
      const items: Score[] = []
      const saved = [...new Set(ids.split(',').filter(Boolean))]
      for (let index = 0; index < saved.length; index += 100) {
        const params = new URLSearchParams({
          ids: saved.slice(index, index + 100).join(','),
          limit: '100',
          sort: 'selection',
        })
        items.push(...(await api<Result>('/scores?' + params, { signal })).items)
      }
      return { items, total: items.length }
    }
    void fetchScores()
      .then((response) => {
        if (!signal.aborted) setSnapshot({ epoch, ids, genre, result: response })
      })
      .catch((e) => {
        if (!signal.aborted) setErr(e.message)
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [catalog, catalogQuery, library, ids, synced, genre, epoch, retry])
  const latest = catalog && !collection && !profile && sort === 'new'
  const matchingCycle =
    catalog && !collection && q && !loading && !err && data && data.total === data.items.length
      ? commonCycle(data.items)
      : undefined
  const program = matchingCycle && data && inProgramOrder(matchingCycle, data.items)
  const freeShelf =
    catalog &&
    !latest &&
    !collection &&
    !profile &&
    page === 1 &&
    maxPrice === '0' &&
    !(q || arranged || genre || level || keys || tonality || hasLength)
  const heading = collection
    ? 'В подборке'
    : profile
      ? 'Все пьесы'
      : catalog
        ? 'Каталог нот'
        : library
          ? 'Моя библиотека'
          : 'Избранное'
  const Heading = catalog ? 'h2' : 'h1'
  return (
    <>
      {historyEpoch === epoch && !checking && (
        <Modal title="Недавно слушали" close={() => showHistory(undefined)} wide>
          <Suspense fallback={<p role="status">Открываем историю…</p>}>
            <Recent actions={actions} close={() => showHistory(undefined)} />
          </Suspense>
        </Modal>
      )}
      {comparison && comparison.epoch === epoch && !checking && (
        <Modal title="Сравнить уровни" close={() => compare(undefined)} wide>
          <Suspense fallback={<p role="status">Открываем версии…</p>}>
            <GalleryLevels
              key={comparison.score.id}
              score={comparison.score}
              p={actions.p}
              open={(score) => {
                compare(undefined)
                actions.open(score)
              }}
            />
          </Suspense>
        </Modal>
      )}
      {moodOpen && catalog && !checking && (
        <Modal title="По настроению" close={() => showMood(false)} wide>
          <Suspense fallback={<p role="status">Подбираем музыку…</p>}>
            <MoodPicker
              key={epoch}
              query={catalogQuery}
              genre={genre}
              second={withGenre}
              p={actions.p}
              apply={(first, next) => {
                setGenre(first)
                setSecond(next)
                setPage(1)
                showMood(false)
              }}
              open={(score) => {
                showMood(false)
                actions.open(score)
              }}
            />
          </Suspense>
        </Modal>
      )}
      {choosingKey && (
        <Modal title="Тональность" close={() => showKeys(false)}>
          <TonalityFilter
            active={tonality}
            counts={data?.tonalityCounts}
            loading={loading}
            apply={(choice) => {
              setTonality(choice)
              setPage(1)
              showKeys(false)
            }}
          />
        </Modal>
      )}
      {lengthOpen && (
        <Modal title="Длина пьесы" close={() => showLength(false)}>
          <LengthFilter
            active={length}
            apply={(values) => {
              setLength(values)
              setPage(1)
              showLength(false)
            }}
          />
        </Modal>
      )}
      {picking && (
        <Modal title="Подбор по клавишам" close={() => setPicking(false)}>
          <InstrumentFilter
            active={instrument}
            apply={(selection) => {
              if (selection) rememberKeys(selection)
              setInstrument(selection)
              setPage(1)
              setPicking(false)
            }}
          />
        </Modal>
      )}
      {collection && <CollectionHero collection={collection} home={home} />}
      {profile && (
        <ComposerHero
          profile={profile}
          items={!err && !loading ? data?.items : undefined}
          go={go}
          actions={actions}
          filtered={filters}
        />
      )}
      {catalog && !collection && !profile && (
        <section className="hero wrap">
          <div className="wrap">
            <h1>Ноты для фортепиано</h1>
            <CatalogIntro go={go} latest={latest && !filters && page === 1} />
            <form
              className="search"
              role="search"
              onSubmit={(e) => {
                e.preventDefault()
                setQ(query.trim())
                setPage(1)
                results.current?.scrollIntoView({ behavior: 'smooth' })
              }}
            >
              <Search size={22} aria-hidden="true" />
              <input
                type="search"
                aria-label="Поиск нот"
                title="Название, композитор, аранжировщик или номер произведения"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={wide ? 'Пьеса, автор или опус' : 'Пьеса или автор'}
                maxLength={200}
              />
              {query && (
                <button
                  type="button"
                  className="icon"
                  aria-label="Очистить поиск"
                  onClick={() => {
                    setQ('')
                    setQuery('')
                    setPage(1)
                  }}
                >
                  <X />
                </button>
              )}
              <button type="submit" className="primary">
                Найти
              </button>
            </form>
          </div>
        </section>
      )}
      {catalog && !collection && !profile && !filters && !latest && page === 1 && (
        <>
          {!checking && <StudyShortcut key={actions.p.userId ?? 'guest'} actions={actions} />}
          <CollectionShelf go={go} />
        </>
      )}
      {freeShelf && <CycleShelf go={go} featured />}
      <section className="wrap catalog" ref={results}>
        <div className={catalog ? 'section-head storefront-head' : 'section-head'}>
          <div className="results-title">
            <Heading>
              {heading} {data && <span className="count">{data.total}</span>}
            </Heading>
            {data && !err && !loading && !program && (
              <PlaySelection
                actions={actions}
                items={data.items}
                title={collection?.title || profile?.name || q || heading}
              />
            )}
            {!library && (
              <button
                type="button"
                className="recent-trigger"
                disabled={checking || !actions.p.historyReady}
                title="Недавно слушали"
                aria-label="Недавно слушали"
                aria-haspopup="dialog"
                onClick={() => {
                  if (actions.p.clipRange) actions.p.stop()
                  showHistory(epoch)
                }}
              >
                <History size={19} aria-hidden />
                <span>Недавно слушали</span>
              </button>
            )}
          </div>
          <div className="options">
            {library && (
              <button className="secondary order-link" onClick={orders}>
                <ReceiptText />
                Мои заказы
              </button>
            )}
            {catalog && (
              <>
                <label className={'choice genre-choice' + (genre ? ' active' : '')}>
                  <span>{genre ? genres[genre] : 'Жанр'}</span>
                  <ChevronDown size={16} />
                  <select
                    aria-label="Жанр"
                    title="Жанр и настроение"
                    value={genre}
                    onChange={(e) => {
                      const tag = e.target.value
                      setGenre(isGenre(tag) ? tag : '')
                      setSecond('')
                      setPage(1)
                    }}
                  >
                    <option value="">Все жанры и настроения</option>
                    {genreGroups.map((g) => (
                      <optgroup key={g.name} label={g.name}>
                        {g.tags.map((k) => (
                          <option key={k} value={k}>
                            {genres[k]}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className={'choice' + (level ? ' active' : '')}>
                  <SlidersHorizontal size={17} />
                  {level ? levels[+level] : 'Сложность'}
                  <ChevronDown size={16} />
                  <select
                    aria-label="Сложность"
                    value={level}
                    onChange={(e) => {
                      setLevel(e.target.value)
                      setPage(1)
                    }}
                  >
                    {levels.map((l, i) => (
                      <option key={l} value={i || ''}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={'choice' + (maxPrice ? ' active' : '')}>
                  {maxPrice ? priceLimit(+maxPrice) : 'Цена'}
                  <ChevronDown size={16} />
                  <select
                    aria-label="Цена"
                    value={maxPrice}
                    onChange={(e) => {
                      setMax(e.target.value)
                      setPage(1)
                    }}
                  >
                    <option value="">Любая цена</option>
                    {prices.map((n) => (
                      <option value={n} key={n}>
                        {priceLimit(n)}
                      </option>
                    ))}
                  </select>
                </label>
                <KeysButton active={instrument} open={() => setPicking(true)} />
                <LengthButton active={length} open={() => showLength(true)} />
                <Sort
                  selection={Boolean(collection)}
                  value={sort}
                  change={(s) => {
                    setSort(s)
                    setPage(1)
                  }}
                />
              </>
            )}
            <div className="layout">
              <button
                type="button"
                className="icon"
                aria-label="Сетка"
                aria-pressed={grid}
                onClick={() => setGrid(true)}
              >
                <LayoutGrid />
              </button>
              <button
                type="button"
                className="icon"
                aria-label="Список"
                aria-pressed={!grid}
                onClick={() => setGrid(false)}
              >
                <List />
              </button>
            </div>
          </div>
        </div>
        {catalog && (
          <div className="catalog-helpers">
            {!collection && !profile && !checking && (
              <FirstPiece
                key={epoch}
                actions={actions}
                instrument={instrument}
                pickKeys={() => setPicking(true)}
              />
            )}
            <button
              type="button"
              className="link mood-trigger"
              onClick={() => {
                if (actions.p.clipRange) actions.p.stop()
                if (query.trim() !== q) {
                  setQ(query.trim())
                  setPage(1)
                }
                showMood(true)
              }}
              aria-haspopup="dialog"
              disabled={checking}
            >
              <Headphones aria-hidden="true" />
              Настроение
            </button>
            <TonalityButton active={tonality} open={() => showKeys(true)} />
          </div>
        )}
        {latest && page === 1 && !loading && !err && !!data?.items.length && (
          <p className="latest-note">Для каждой пьесы показано последнее издание, подходящее по фильтрам.</p>
        )}
        {mode === '/favorites' && !checking && !err && data?.items.length ? (
          <Suspense fallback={null}>
            <Program key={epoch} items={data.items} actions={actions} />
          </Suspense>
        ) : null}
        {library && actions.p.userId && data?.items.length && !err ? (
          <ResumePractice
            items={data.items}
            userId={actions.p.userId}
            resume={(score, segment) => {
              actions.open(score)
              actions.p.practice(score, segment)
            }}
          />
        ) : null}
        {filters && (
          <div className="refine" role="group" aria-label="Применённые фильтры">
            {instrument &&
              filterButton(keyCount(instrument) + ' · ' + spanLabel(instrument), () =>
                setInstrument(undefined),
              )}
            {tonality && filterButton(keyName(tonality), () => setTonality(''))}
            {arranged && filterButton('С выбором сложности', () => setArranged(false))}
            {q &&
              filterButton('Поиск «' + q + '»', () => {
                setQuery('')
                setQ('')
              })}
            {q && query.trim() === q && (
              <GenreQuery
                query={q}
                genre={genre}
                withGenre={withGenre}
                apply={(first, second) => {
                  setGenre(first)
                  setSecond(second)
                  setQ('')
                  setQuery('')
                  setPage(1)
                  results.current
                    ?.querySelector<HTMLSelectElement>('.genre-choice select')
                    ?.focus({ preventScroll: true })
                }}
              />
            )}
            {genre &&
              filterButton(genres[genre], () => {
                setGenre(withGenre)
                setSecond('')
              })}
            {withGenre && filterButton(genres[withGenre], () => setSecond(''))}
            {length.maxPages &&
              filterButton(length.maxPages === 1 ? '1 страница' : 'До ' + length.maxPages + ' стр.', () =>
                setLength({ ...length, maxPages: undefined }),
              )}
            {length.maxDuration &&
              filterButton('До ' + clock(length.maxDuration * 1000), () =>
                setLength({ ...length, maxDuration: undefined }),
              )}
            {length.complete &&
              filterButton('Без учебных фрагментов', () => setLength({ ...length, complete: false }))}
            {level && filterButton(levels[+level], () => setLevel(''))}
            {maxPrice && filterButton(priceLimit(+maxPrice), () => setMax(''))}
            <button className="link" onClick={clear}>
              Сбросить фильтры
            </button>
            {genre && (cues[genre] || (withGenre && cues[withGenre])) && (
              <span className="genre-cue">{cues[genre] || (withGenre && cues[withGenre])}</span>
            )}
          </div>
        )}
        {genre && genre === snapshot?.genre && !err && (
          <GenrePairs
            key={genre}
            loading={loading}
            genre={genre}
            selected={withGenre}
            counts={data?.genreCounts}
            change={(tag) => {
              setSecond(tag)
              setPage(1)
            }}
          />
        )}
        {collection && !checking && !filters && !loading && !err && data && (
          <StudyProgress collection={collection} items={data.items} actions={actions} />
        )}
        {collection && !checking && !loading && !err && data && (
          <CollectionReading items={data.items} go={go} />
        )}
        {catalog && (
          <MinuetComparison
            items={
              q && !collection && !loading && !err && data && data.total === data.items.length
                ? data.items
                : undefined
            }
            actions={actions}
          />
        )}
        {matchingCycle && <CycleMatch cycle={matchingCycle} actions={actions} go={go} program={program} />}
        {unavailable > 0 && data && (
          <div className="feedback-message">
            <span>Недоступных изданий в избранном — {unavailable}</span>
            <button
              type="button"
              className="link"
              onClick={() => actions.favorites.keepAvailable(data.items)}
            >
              Убрать недоступные
            </button>
          </div>
        )}
        {synced && actions.favorites.error && !data?.items.length ? null : synced &&
          actions.favorites.busy &&
          !data?.items.length ? (
          <div className="empty" role="status">
            Загружаем избранное…
          </div>
        ) : err ? (
          <div className="empty" role="alert">
            <p>{err}</p>
            <button className="secondary" onClick={() => setRetry(retry + 1)}>
              Повторить
            </button>
          </div>
        ) : !data && loading ? (
          <div className="empty" role="status">
            Загружаем ноты…
          </div>
        ) : !data?.items.length ? (
          <div className="empty">
            <Music2 />
            <h3>
              {catalog
                ? 'Ничего не найдено'
                : library
                  ? 'Здесь будут ваши покупки'
                  : 'Сохраните любимые ноты'}
            </h3>
            <p>
              {catalog
                ? 'Попробуйте другое название или измените фильтры.'
                : library
                  ? 'После покупки здесь можно слушать произведение и скачивать оба файла.'
                  : synced
                    ? 'Нажмите на сердце на обложке. Избранное будет доступно на всех ваших устройствах.'
                    : 'Нажмите на сердце на обложке. Подборка сохранится в этом браузере.'}
            </p>
            <div className="empty-choices">
              {catalog && q && (arranged || genre || level || maxPrice || keys || tonality || hasLength) ? (
                <button
                  className="secondary"
                  onClick={() => {
                    clear()
                    setQuery(q)
                    setQ(q)
                  }}
                >
                  Искать без фильтров
                </button>
              ) : (
                <button
                  className="secondary"
                  onClick={catalog && ((!collection && !profile) || filters) ? clear : home}
                >
                  {profile && filters
                    ? 'Все пьесы автора'
                    : catalog && collection && filters
                      ? 'Вся подборка'
                      : 'Перейти в каталог'}
                </button>
              )}
              {catalog && q && !loading && (
                <button
                  className="primary"
                  onClick={() =>
                    actions.suggest({ title: q.slice(0, 120), artist: '', level: Number(level) || 1 })
                  }
                >
                  Предложить пьесу
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className={grid ? 'grid' : 'grid rows'} aria-busy={loading}>
            {data.items.map((s) => (
              <Card
                key={s.id}
                s={s}
                actions={actions}
                grid={grid}
                profile={profile}
                go={go}
                compare={(score) => {
                  if (actions.p.clipRange) actions.p.stop()
                  compare({ score, epoch })
                }}
              />
            ))}
          </div>
        )}
        {catalog && data && data.total > pageSize && (
          <div className="paging">
            <button
              className="secondary"
              disabled={page <= 1}
              onClick={() => {
                setPage(page - 1)
                results.current?.scrollIntoView()
              }}
            >
              <ChevronLeft />
              Назад
            </button>
            {page} / {Math.ceil(data.total / pageSize)}
            <button
              className="secondary"
              disabled={page * pageSize >= data.total}
              onClick={() => {
                setPage(page + 1)
                results.current?.scrollIntoView()
              }}
            >
              Далее
              <ChevronRight />
            </button>
          </div>
        )}
      </section>
      {catalog && !collection && !profile && !filters && page === 1 && (
        <>
          <Composers go={go} />
          <CycleShelf go={go} />
        </>
      )}
      {catalog && !collection && !profile && !filters && page === 1 && <JournalShelf go={go} />}
    </>
  )
}

const prices = [0, 20000, 25000, 30000, 35000, 50000, 100000]
const priceLimit = (n: number) => (n === 0 ? 'Бесплатно' : 'До ' + price(n))
const sorts: Record<string, string> = {
  popular: 'По популярности',
  new: 'Сначала новые',
  asc: 'Сначала дешевле',
  desc: 'Сначала дороже',
}
const compactSorts: Record<string, string> = {
  popular: 'Популярные',
  new: 'Новые',
  asc: 'Дешевле',
  desc: 'Дороже',
  selection: 'Подборка',
}
function Sort({
  value,
  change,
  selection,
}: {
  value: string
  change: (s: string) => void
  selection: boolean
}) {
  return (
    <label className="choice sort">
      <ArrowDownWideNarrow size={18} />
      <span className="long-sort">{value === 'selection' ? 'По подборке' : sorts[value]}</span>
      <span className="compact-sort">{compactSorts[value]}</span>
      <ChevronDown size={16} />
      <select aria-label="Сортировка" value={value} onChange={(e) => change(e.target.value)}>
        {selection && <option value="selection">По подборке</option>}
        {Object.entries(sorts).map(([v, s]) => (
          <option key={v} value={v}>
            {s}
          </option>
        ))}
      </select>
    </label>
  )
}
