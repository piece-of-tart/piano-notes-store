import { lazy, Suspense, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Music2,
  Headphones,
  History,
  ReceiptText,
} from 'lucide-react'
import type { Actions } from './app/actions'
import { ScoreCard } from './catalog/ScoreCard'
import { useScores } from './catalog/useScores'
import { SearchHeader, FilterChoices, AppliedFilters } from './catalog/FilterControls'
import { useFilters } from './catalog/useFilters'
import type { Score } from './shared'
import { ResumePractice } from './player/PracticePanel'
import { StudyShortcut, StudyProgress } from './study/Study'
import { CollectionReading } from './journal/CollectionReading'
import { JournalShelf } from './journal/JournalShelf'
import { CollectionShelf, CollectionHero, PlaySelection } from './Listening'
import { commonCycle, CycleMatch, CycleShelf, inProgramOrder } from './CycleShelf'
import { Modal } from './shared/Modal'
import { InstrumentFilter } from './instrument/Keyboard'
import { rememberKeys } from './instrument/keyboard'
import { TonalityButton, TonalityFilter } from './tonality/TonalityFilter'
import { LengthFilter } from './length/LengthFilter'
import { GenrePairs } from './GenrePairs'
import { MinuetComparison } from './MinuetComparison'
import { FirstPiece } from './firstPiece/FirstPiece'
import { ComposerHero, Composers, useGalleryReturn } from './composers/Composers'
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
  const controls = useFilters(mode)
  const {
    collection,
    profile,
    pageSize,
    query,
    q,
    level,
    instrument,
    keys,
    arranged,
    genre,
    withGenre,
    length,
    tonality,
    hasLength,
    maxPrice,
    sort,
    page,
    grid,
    catalogQuery,
    change,
    clear,
    setPage,
    setGrid,
  } = controls
  const [picking, setPicking] = useState(false)
  const [comparison, compare] = useState<{ score: Score; epoch: string }>()
  const [historyEpoch, showHistory] = useState<string>()
  const [moodOpen, showMood] = useState(false)
  const [choosingKey, showKeys] = useState(false)
  const [lengthOpen, showLength] = useState(false)
  const memberList = mode === '/favorites' ? actions.favorites.items : undefined
  const results = useRef<HTMLDivElement>(null)
  const filters = Boolean(q || controls.filtered)
  const { data, err, loading, unavailable, synced, loadedGenre, retry } = useScores({
    mode,
    epoch,
    catalogQuery,
    genre,
    memberList,
    likes: actions.likes,
  })
  useGalleryReturn(!loading && !!data)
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
                change({ genre: first, withGenre: next })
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
              change({ tonality: choice })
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
              change({ length: values })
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
              change({ instrument: selection })
              setPicking(false)
            }}
          />
        </Modal>
      )}
      {collection && <CollectionHero collection={collection} home={home} items={data?.items} />}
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
        <SearchHeader
          filters={controls}
          go={go}
          latest={latest && !filters && page === 1}
          reveal={() => results.current?.scrollIntoView({ behavior: 'smooth' })}
        />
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
              <FilterChoices
                filters={controls}
                pickKeys={() => setPicking(true)}
                pickLength={() => showLength(true)}
              />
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
                  change({}, query)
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
          <AppliedFilters
            filters={controls}
            focusGenre={() =>
              results.current
                ?.querySelector<HTMLSelectElement>('.genre-choice select')
                ?.focus({ preventScroll: true })
            }
          />
        )}
        {genre && genre === loadedGenre && !err && (
          <GenrePairs
            key={genre}
            loading={loading}
            genre={genre}
            selected={withGenre}
            counts={data?.genreCounts}
            change={(tag) => {
              change({ withGenre: tag })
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
            <button className="secondary" onClick={retry}>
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
              {catalog && q && controls.filtered ? (
                <button className="secondary" onClick={() => clear(true)}>
                  Искать без фильтров
                </button>
              ) : (
                <button
                  className="secondary"
                  onClick={catalog && ((!collection && !profile) || filters) ? () => clear() : home}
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
              <ScoreCard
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
