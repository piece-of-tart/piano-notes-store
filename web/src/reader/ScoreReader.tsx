import {
  createContext,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react'
import {
  Bookmark,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  CornerUpLeft,
  LoaderCircle,
  Maximize,
  Minimize,
  Minus,
  Music2,
  Play,
  Plus,
  RotateCcw,
  ScanLine,
  FileMusic,
  UnfoldHorizontal,
} from 'lucide-react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { PlayButton, type Playback } from '../Playback'
import { CorrectionControl, type CorrectionPlace } from '../corrections/CorrectionControl'
import { Duet, duetHint, type DuetProps } from './Duet'
import { ReadingOptions } from './ReadingOptions'
import { beatAt, phrases, type Phrase, type PhraseLayout } from './phrases'
import { api, clock, type Score } from '../shared'
import { PageCanvas } from './PageCanvas'
import { canRead, SightNavigation, SightReading } from './SightReading'
import { entriesOnPage } from './pageCues'
import { Hands } from '../player/Hands'
import { duetCue, duetExample } from '../player/practice'
import { bookmarkKey, useBookmark } from './useBookmark'
import './reader.css'

// The signed URL is short-lived. Fetch once while it is valid, then hand the
// bytes to the worker. Page turns must not reissue downloads or range requests.
async function download(id: string, signal: AbortSignal) {
  const { url } = await api<{ url: string }>('/media/' + id + '/pdf', { signal, cache: 'no-store' })
  const response = await fetch(url, { signal, mode: 'same-origin', redirect: 'error', cache: 'no-store' })
  if (!response.ok) throw new Error('PDF unavailable')
  return response.arrayBuffer()
}

function useDocument(id: string) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    const { signal } = request
    let task: PDFDocumentLoadingTask | undefined
    async function load() {
      if (signal.aborted) return
      const [lib, data] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), download(id, signal)])
      if (signal.aborted) return
      lib.GlobalWorkerOptions.workerSrc = workerUrl
      const base = location.origin + '/pdfjs/'
      task = lib.getDocument({
        data,
        cMapUrl: base + 'cmaps/',
        standardFontDataUrl: base + 'standard_fonts/',
        wasmUrl: base + 'wasm/',
        useWasm: false,
      })
      const document = await task.promise
      if (!signal.aborted) setPdf(document)
    }

    function cancel() {
      request.abort()
      void task?.destroy()
      task = undefined
    }
    const timeout = window.setTimeout(() => {
      setError(true)
      cancel()
    }, 60_000)
    void Promise.resolve()
      .then(load)
      .catch(() => {
        if (!signal.aborted) setError(true)
      })
      .finally(() => window.clearTimeout(timeout))
    return () => {
      cancel()
      window.clearTimeout(timeout)
    }
  }, [id, attempt])
  function retry() {
    setPdf(undefined)
    setError(false)
    setAttempt((n) => n + 1)
  }
  return { pdf, error, setError, retry }
}

// Pass clock updates only to playback-aware controls. The PDF view updates
// on a new page cue, not on every tick of the transport.
const ReaderPlayer = createContext<Playback | null>(null)
export type ReaderFeedback = {
  resume?: CorrectionPlace
  onResume: () => void
  onSignIn: (place: CorrectionPlace) => void
}
const Feedback = createContext<ReaderFeedback | undefined>(undefined)

function FeedbackButton({ score, page }: { score: Score; page: number }) {
  const props = useContext(Feedback)
  const p = useContext(ReaderPlayer)!
  return props ? <CorrectionControl score={score} page={page} p={p} {...props} /> : null
}

function DuetControls(props: DuetProps) {
  const p = useContext(ReaderPlayer)!
  return <Duet {...props} p={p} />
}

function PhrasePicker({
  score,
  options,
  phrase,
  choose,
}: {
  score: Score
  options: Phrase[]
  phrase: Phrase
  choose: (first: number) => void
}) {
  const p = useContext(ReaderPlayer)!
  const duet = p.current(score) ? p.duet : undefined
  return (
    <label className="reader-bars">
      <span aria-hidden="true">
        <span>Такты </span>
        {phrase.cue.label} <ChevronDown size={14} />
      </span>
      <select
        aria-label="Такты дуэта"
        value={phrase.cue.first}
        onChange={(e) => {
          const first = Number(e.target.value)
          choose(first)
          if (!duet) return
          const example = duetExample(score.id, duet.hand, p.speed, first)
          if (example) p.practice(score, example)
        }}
      >
        {options.map(({ cue }) => (
          <option key={cue.first} value={cue.first} disabled={score.durationMs < cue.end}>
            {cue.first === 3 ? cue.label + ' · Связать фразы' : 'Такты ' + cue.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function FullScreenHands({ score }: { score: Score }) {
  const p = useContext(ReaderPlayer)!
  if (p.current(score) && p.duet) return null
  return <Hands score={score} p={p} />
}

function ListenFromPage({ score, page, follow }: { score: Score; page: number; follow: () => void }) {
  const p = useContext(ReaderPlayer)!
  const [visit, setVisit] = useState(0)
  const entries = entriesOnPage(score, page)
  const at = entries[visit]
  if (!score.owned || at === undefined || at >= score.durationMs) return null
  const label = 'Слушать со страницы ' + page
  return (
    <>
      <button
        type="button"
        className="reader-from"
        aria-label={label}
        title={label + ' · ' + clock(at)}
        onClick={() => {
          follow()
          p.startAt(score, at, 'page')
        }}
      >
        <Play size={14} fill="currentColor" />
        <span>Со стр. {page}</span>
        {entries.length === 1 && <time>{clock(at)}</time>}
      </button>
      {entries.length > 1 && (
        <label className="reader-visit">
          <span aria-hidden="true">
            {clock(at)} <ChevronDown size={14} />
          </span>
          <select
            aria-label={'Место в записи для страницы ' + page}
            value={visit}
            onChange={(e) => setVisit(Number(e.target.value))}
          >
            {entries.map((time, i) => (
              <option value={i} key={time}>
                {clock(time)} · {i === 0 ? 'С начала страницы' : 'Возврат ' + i}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  )
}

function BarMarker({ score, phrase, layout }: { score: Score; phrase: Phrase; layout: PhraseLayout }) {
  const p = useContext(ReaderPlayer)!
  if (!p.current(score) || !p.loop || p.status === 'error') return null
  if (p.loop.start !== phrase.cue.start || p.loop.end !== phrase.cue.end) return null
  const bar = Math.floor(beatAt(p.position, phrase.cue) / 3)
  const box = layout.bars[bar]
  return (
    <span
      aria-hidden="true"
      data-bar={phrase.cue.first + bar}
      style={{
        left: (box.left * 100) / layout.width + '%',
        width: (box.width * 100) / layout.width + '%',
        top: (box.top * 100) / layout.height + '%',
        height: (layout.high * 100) / layout.height + '%',
      }}
    />
  )
}

function MusicControls({ score, compact }: { score: Score; compact: boolean }) {
  const p = useContext(ReaderPlayer)!
  const current = p.current(score)
  if (compact ? !current : current && p.duet) return null
  const restart = p.loop ? 'К началу повтора' : 'К началу пьесы'
  return (
    <div className="reader-audio" role="group" aria-label="Управление музыкой">
      <PlayButton s={score} p={p} />
      {compact && p.duet && <span aria-live="polite">{duetHint(p)}</span>}
      <button
        className="icon reader-restart"
        type="button"
        title={restart}
        aria-label={restart}
        disabled={!current || !p.duration}
        onClick={() => p.seek(p.loop?.start ?? 0)}
      >
        <RotateCcw />
      </button>
      <span className="reader-clock">
        {clock(current ? p.position : 0)} / {clock(current && p.loop ? p.loop.end : score.durationMs)}
      </span>
      {current && p.error && (
        <span role="alert" className="reader-pending reader-audio-error">
          {p.error}
        </span>
      )}
    </div>
  )
}

export function ScoreReader({
  score,
  pageRef,
  userId,
  initialPage,
  cue,
  p,
  feedback,
  browse,
  suggestedBar,
}: {
  score: Score
  pageRef: RefObject<number>
  userId?: string
  initialPage?: number
  cue?: number
  p: Playback
  feedback?: ReaderFeedback
  browse?: (path: string) => void
  suggestedBar?: number
}) {
  const key = bookmarkKey(userId ?? 'guest', score.id)
  return score.owned ? (
    <ReaderPlayer.Provider value={p}>
      <Feedback.Provider value={feedback}>
        <SightNavigation.Provider value={browse}>
          <Reader
            key={key}
            score={score}
            pageRef={pageRef}
            allowReading={!!browse && canRead(score)}
            bookmarkKey={key}
            cue={cue}
            playingBar={p.current(score) && p.loop ? duetCue(score.id, p.loop)?.first : suggestedBar}
            initialPage={initialPage}
            stopClip={p.clipRange ? p.stop : undefined}
          />
        </SightNavigation.Provider>
      </Feedback.Provider>
    </ReaderPlayer.Provider>
  ) : null
}

const zooms = [100, 125, 150, 200, 250, 300]

const Reader = memo(function Reader({
  score,
  pageRef,
  bookmarkKey,
  initialPage,
  cue,
  stopClip,
  playingBar,
  allowReading,
}: {
  score: Score
  pageRef: RefObject<number>
  bookmarkKey: string
  initialPage?: number
  cue?: number
  stopClip?: () => void
  playingBar?: number
  allowReading: boolean
}) {
  const { pdf, error, setError, retry } = useDocument(score.id)
  const region = useRef<HTMLElement>(null)
  const [storyPage] = useState(() => {
    const place = history.state?.storyPlace
    if (initialPage !== undefined || place?.id !== score.id || score.price || score.state !== 'published')
      return
    const page: number = place.page
    if (Number.isSafeInteger(page) && page >= 1 && page <= score.pages) return page
    return undefined
  })
  const [manualPage, setPage] = useState(initialPage ?? storyPage)
  const [shown, setShown] = useState(0)
  const [zoom, setZoom] = useState(0)
  const [fitWidth, setFitWidth] = useState(false)
  const [closeup, showBars] = useState(false)
  const [partner, setPartner] = useState<DuetProps['partner']>('left')
  const [expanded, setExpanded] = useState(false)
  const [compact, setCompact] = useState(false)
  const [continued] = useState(() => allowReading && history.state?.sightRead === score.id)
  const [reading, read] = useState(continued)
  const modal = useRef<HTMLDialogElement>(null)
  const expand = useRef<HTMLButtonElement>(null)
  const followButton = useRef<HTMLButtonElement>(null)
  const count = pdf?.numPages ?? score.pages
  // Follow an incoming saved or shared passage once, without changing
  // the sound if the reader later inspects different bars on the page.
  const [selection, select] = useState({ first: playingBar ?? 1, playingBar })
  if (selection.playingBar !== playingBar) {
    select({ first: playingBar ?? selection.first, playingBar })
  }
  const options = count === 1 ? phrases.get(score.id) : undefined
  const phrase = options?.find((f) => f.cue.first === selection.first)
  const focused = closeup ? phrase : undefined
  const fitToggle = expanded && !zoom
  const fitLabel = fitWidth ? 'Показать весь лист' : 'Показать ноты по ширине'
  const scaleLabel = fitToggle
    ? fitLabel
    : fitWidth
      ? 'Вернуть масштаб по ширине'
      : 'Показать страницу целиком'
  const synced = cue !== undefined && score.pages === count
  const follow = synced && manualPage === undefined
  const page = manualPage && manualPage <= count ? manualPage : synced ? cue : 1
  const turn = (delta: number) => {
    if (page + delta >= 1 && page + delta <= count) setPage(page + delta)
  }
  const { saved, marked, toggle: bookmark, notice } = useBookmark(bookmarkKey, page, count)
  const markTitle = marked ? 'Убрать закладку' : saved ? 'Перенести закладку сюда' : 'Запомнить страницу'

  useLayoutEffect(() => {
    pageRef.current = page
  }, [pageRef, page])

  useEffect(() => {
    if (!storyPage) return
    region.current?.focus({ preventScroll: true })
    region.current?.scrollIntoView({ block: 'start' })
  }, [storyPage])

  useLayoutEffect(() => {
    if (!continued || history.state?.sightRead !== score.id) return
    const state = { ...history.state }
    delete state.sightRead
    history.replaceState(state, '')
  }, [continued, score.id])

  useLayoutEffect(() => {
    const dialog = modal.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [expanded])

  function toggle() {
    if (expanded) {
      setCompact(false)
      if (fitWidth) {
        setFitWidth(false)
        setZoom(0)
      }
      requestAnimationFrame(() => expand.current?.focus({ preventScroll: true }))
    } else stopClip?.()
    setExpanded(!expanded)
  }

  const view = (
    <section
      ref={region}
      tabIndex={-1}
      className={synced ? 'score-reader with-cues' : 'score-reader'}
      aria-label="Просмотр нот"
      data-music-only={compact}
      onKeyDown={(e) => {
        if (
          !pdf ||
          error ||
          !(e.target instanceof Element) ||
          e.target.closest('input, select, textarea, [role="slider"]') ||
          e.target.closest('dialog') !== e.currentTarget.closest('dialog')
        )
          return
        if (e.key === 'PageDown' || (e.key === 'ArrowRight' && !zoom)) turn(1)
        else if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && !zoom)) turn(-1)
        else return
        e.preventDefault()
      }}
    >
      <div className="reader-tools">
        {compact && count === 1 ? null : phrase && options ? (
          <>
            <PhrasePicker
              score={score}
              options={options}
              phrase={phrase}
              choose={(first) => select({ first, playingBar })}
            />
            <button
              type="button"
              className="reader-phrase"
              aria-pressed={closeup}
              aria-label={closeup ? 'Вернуться к полной странице' : 'Увеличить такты ' + phrase.cue.label}
              title={closeup ? 'Вернуться к полной странице' : 'Увеличить такты ' + phrase.cue.label}
              onClick={() => showBars(!closeup)}
              disabled={!pdf || error}
            >
              {closeup ? <FileMusic size={17} /> : <ScanLine size={17} />}
              <span>{closeup ? 'Весь лист' : 'Увеличить'}</span>
            </button>
          </>
        ) : (
          <>
            <button
              className="icon"
              aria-label="Предыдущая страница"
              disabled={!pdf || error || page <= 1}
              onClick={() => turn(-1)}
            >
              <ChevronLeft />
            </button>
            <label className="reader-number">
              <span aria-live="polite">
                {page} / {count}
              </span>
              {pdf && !error && count > 1 && count <= 500 && (
                <select
                  aria-label="Перейти на страницу"
                  value={page}
                  onChange={(e) => setPage(+e.target.value)}
                >
                  {Array.from({ length: count }, (_, i) => (
                    <option key={i}>{i + 1}</option>
                  ))}
                </select>
              )}
            </label>
            <button
              className="icon"
              aria-label="Следующая страница"
              disabled={!pdf || error || page >= count}
              onClick={() => turn(1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
        {!compact && count > 1 && (
          <button
            className="icon reader-bookmark"
            title={markTitle}
            aria-label={markTitle}
            aria-pressed={marked}
            disabled={!pdf || error}
            onClick={bookmark}
          >
            <Bookmark fill={marked ? 'currentColor' : 'none'} />
          </button>
        )}
        {!compact && saved && !marked && count > 1 && (
          <button
            className="reader-jump"
            aria-label={'К закладке на странице ' + saved}
            disabled={!pdf || error}
            onClick={() => setPage(saved)}
          >
            <CornerUpLeft size={14} />
            <span>К стр.</span> <b>{saved}</b>
          </button>
        )}
        <span className="reader-divider" />
        {expanded && (
          <>
            <MusicControls score={score} compact={compact} />
            <span className="reader-divider" />
          </>
        )}
        {!focused && !compact && (
          <>
            <button
              className="icon"
              aria-label="Уменьшить масштаб"
              disabled={!zoom}
              onClick={() => setZoom(zoom - 1)}
            >
              <Minus />
            </button>
            <button
              className="reader-scale"
              aria-label={scaleLabel}
              title={scaleLabel}
              onClick={() => (fitToggle ? setFitWidth(!fitWidth) : setZoom(0))}
            >
              {fitToggle ? (
                <>
                  {fitWidth ? <FileMusic size={17} /> : <UnfoldHorizontal size={17} />}
                  <span>{fitWidth ? 'Весь лист' : 'По ширине'}</span>
                </>
              ) : (
                zooms[zoom] + '%'
              )}
            </button>
            <button
              className="icon"
              aria-label="Увеличить масштаб"
              disabled={zoom === zooms.length - 1}
              onClick={() => setZoom(zoom + 1)}
            >
              <Plus />
            </button>
          </>
        )}
        {expanded && <ReadingOptions compact={compact} change={setCompact} />}
        <button
          className="icon"
          ref={expand}
          aria-label={expanded ? 'Выйти из полноэкранного режима' : 'Ноты на весь экран'}
          onClick={toggle}
        >
          {expanded ? <Minimize /> : <Maximize />}
        </button>
      </div>
      {synced && (
        <div className="reader-sync">
          <button
            type="button"
            className="reader-follow"
            ref={followButton}
            onClick={() => setPage(follow ? page : undefined)}
            aria-pressed={follow}
            aria-label="Листать за музыкой"
            title={follow ? 'Перейти к ручному перелистыванию' : 'Вернуться к текущей странице записи'}
          >
            <Music2 size={16} />
            <span>{follow ? 'Листать за музыкой' : 'К музыке · стр. ' + cue}</span>
            <i aria-hidden="true" />
          </button>
          {!follow && pdf && !error && (
            <ListenFromPage
              key={page}
              score={score}
              page={page}
              follow={() => {
                setPage(undefined)
                followButton.current?.focus({ preventScroll: true })
              }}
            />
          )}
        </div>
      )}
      {phrase && !compact && (
        <DuetControls
          score={score}
          expanded={expanded}
          partner={partner}
          setPartner={setPartner}
          cue={phrase.cue}
          read={pdf && !error && allowReading ? () => read(true) : undefined}
        />
      )}
      {expanded && !compact && <FullScreenHands score={score} />}
      <div className="reader-paper" data-phrase={!!focused}>
        {error ? (
          <div className="reader-message" role="alert">
            Не удалось открыть ноты.
            <button type="button" className="secondary" onClick={retry}>
              Загрузить ещё раз
            </button>
          </div>
        ) : !pdf ? (
          <div className="reader-message" role="status">
            <LoaderCircle className="spin" />
            Загружаем ноты…
          </div>
        ) : (
          <PageCanvas
            pdf={pdf}
            phrase={focused}
            page={page}
            shown={shown}
            setShown={setShown}
            zoom={zooms[zoom]}
            fitWidth={fitWidth && !focused}
            turn={turn}
            setError={setError}
            marker={
              focused ? (layout) => <BarMarker score={score} phrase={focused} layout={layout} /> : undefined
            }
          />
        )}
        {notice && (
          <span className="reader-pending reader-notice" role="status">
            {notice}
          </span>
        )}
      </div>
      {!expanded && <FeedbackButton score={score} page={shown || page} />}
    </section>
  )

  return expanded ? (
    <dialog
      className="reader-full"
      aria-label={score.title}
      ref={modal}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (compact) setCompact(false)
        else toggle()
      }}
    >
      {view}
    </dialog>
  ) : (
    <>
      {view}
      {allowReading && reading && pdf && !error && phrase && (
        <ReaderPlayer.Consumer>
          {(p) =>
            p &&
            !p.playing &&
            !p.loop && (
              <SightReading
                score={score}
                pdf={pdf}
                p={p}
                initialBar={phrase.cue.first}
                partner={partner}
                replace={continued}
                close={() => read(false)}
                compare={(first, hand) => {
                  read(false)
                  select({ first, playingBar })
                  setPartner(hand)
                  showBars(true)
                  setExpanded(true)
                }}
              />
            )
          }
        </ReaderPlayer.Consumer>
      )}
    </>
  )
})
