import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, ListMusic, Play, AudioLines } from 'lucide-react'
import { Cover, clock, publicEditions, type Score } from './shared'
import { collections, demoId, type Collection } from './collections'
import { cycles } from './cycles'
import { Modal } from './shared/Modal'
import type { Playback } from './Playback'
import type { Actions } from './app/actions'
import { Favorite, FavoriteStatus } from './shared/ScoreControls'

// The foreground is the editor's illustration. Other sheets in the fan
// follow the current covers of their editions, including seller editions.
const shelfEditions = collections.flatMap((c) => c.editions.slice(1, 2).map(demoId))
function useCollectionArt() {
  const [covers, setCovers] = useState<Map<string, number>>()
  useEffect(() => {
    if (!shelfEditions.length) return
    const controller = new AbortController()
    void publicEditions(shelfEditions, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setCovers(new Map(items.map((s) => [s.id, s.cover])))
      })
      .catch(() => {
        // The collection's own illustration is enough to open it.
      })
    return () => controller.abort()
  }, [])
  return covers
}

export function CollectionShelf({ go }: { go: (path: string) => void }) {
  const covers = useCollectionArt()
  if (!collections.length) return null
  return (
    <section className="wrap shelf" aria-label="Подборки">
      {collections.map((c) => (
        <a
          key={c.key}
          href={'/?collection=' + c.key}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
            event.preventDefault()
            go('/?collection=' + c.key)
          }}
        >
          <span className="covers">
            <Cover n={covers?.get(demoId(c.editions[1] ?? c.editions[0])) ?? c.cover} />
            <Cover n={c.cover} />
          </span>
          <span>
            <b>{c.title}</b>
            <small>{c.caption}</small>
          </span>
          <ChevronRight size={16} />
        </a>
      ))}
    </section>
  )
}

export function CollectionHero({
  collection: c,
  home,
  items,
}: {
  collection: Collection
  home: () => void
  items?: Score[]
}) {
  const cycle = cycles.find((item) => item.key === c.key)
  return (
    <section className={'wrap feature feature-' + c.key + (cycle ? ' cycle-hero' : '')}>
      <div>
        <button className="link" onClick={home}>
          <ArrowLeft size={17} /> Все ноты
        </button>
        {cycle && <span className="cycle-caption">{c.caption}</span>}
        <h1>{c.title}</h1>
        <p>{c.description}</p>
      </div>
      {cycle ? (
        <Cover n={cycle.cover} />
      ) : (
        <div className="album-fan" aria-hidden="true">
          {c.editions
            .slice(1, 3)
            .reverse()
            .map((n) => (
              <Cover key={n} n={items?.find((s) => s.id === demoId(n))?.cover ?? c.cover} />
            ))}
          <Cover n={c.cover} />
        </div>
      )}
    </section>
  )
}

type SetList = { items: Score[]; index: number; title: string }
export function useQueue(p: Playback, suspended: boolean) {
  const [list, setList] = useState<SetList>()
  const [visible, show] = useState(false)
  const current = list && !p.loop && !p.clipRange && p.current(list.items[list.index]) ? list : undefined
  function select(selection: SetList) {
    setList(selection)
    p.start(selection.items[selection.index])
  }
  function skip(step: number) {
    if (!current) return
    const index = current.index + step
    if (index >= 0 && index < current.items.length) select({ ...current, index })
  }
  // Snapshot the visible results at the explicit "Слушать подряд" click.
  // Normal single-piece playback, a change of identity or a route change
  // must never re-activate a stale queue of private editions.
  useEffect(() => {
    if (!current && list) {
      setList(undefined)
      show(false)
    }
  }, [current, list])
  const { start, status } = p
  useEffect(() => {
    if (!current || suspended || status !== 'ended') return
    const index = current.index + 1
    if (index >= current.items.length) return
    setList({ ...current, index })
    start(current.items[index])
  }, [current, suspended, status, start])
  return {
    current,
    visible,
    show,
    skip,
    start: (items: Score[], title: string) => {
      if (items.length) select({ items, title, index: 0 })
    },
    choose: (index: number) => {
      if (current && index !== current.index) select({ ...current, index })
      show(false)
    },
  }
}
export type Queue = ReturnType<typeof useQueue>

export function QueueSheet({ actions }: { actions: Actions }) {
  const { current, choose, show, visible } = actions.queue
  if (!current || !visible) return null
  return (
    <Modal title="Очередь прослушивания" close={() => show(false)}>
      <div className="queue-sheet">
        <span>
          <ListMusic size={19} /> Очередь прослушивания
        </span>
        <h2>{current.title}</h2>
        <FavoriteStatus actions={actions} />
        <ol>
          {current.items.map((s, i) => (
            <li key={s.id} aria-current={i === current.index ? 'true' : undefined}>
              <button type="button" onClick={() => choose(i)} aria-label={'Выбрать — ' + s.title}>
                <Cover n={s.cover} />
                <span>
                  <b>{s.title}</b>
                  <small>{s.composer}</small>
                </span>
                {i === current.index ? (
                  <AudioLines size={17} />
                ) : (
                  <small>{clock(s.owned ? s.durationMs : s.previewMs)}</small>
                )}
              </button>
              <Favorite s={s} actions={actions} />
            </li>
          ))}
        </ol>
      </div>
    </Modal>
  )
}

export function PlaySelection({
  actions,
  items,
  title,
  label = 'Слушать подряд',
}: {
  actions: Actions
  items: Score[]
  title: string
  label?: string
}) {
  const { queue } = actions
  if (items.length < 2) return null
  const playing =
    queue.current &&
    queue.current.items.length === items.length &&
    queue.current.items.every((s, i) => s.id === items[i].id)
  return (
    <button
      className="play-selection"
      aria-label={playing ? 'Открыть очередь' : label}
      title={playing ? 'Открыть очередь' : label + ' · ' + title}
      onClick={() => (playing ? queue.show(true) : queue.start(items, title))}
    >
      {playing ? <ListMusic size={18} /> : <Play size={14} fill="currentColor" />}
      <span>{playing ? 'Очередь' : label}</span>
    </button>
  )
}
