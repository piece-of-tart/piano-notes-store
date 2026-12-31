import { useEffect, useId, useState } from 'react'
import { ChevronDown, Clock3, Music2, RefreshCw, Tickets } from 'lucide-react'
import type { Actions } from '../app/actions'
import { PlaySelection } from '../Listening'
import { api, clock, Cover, levels, type Schema, type Score } from '../shared'
import { InstrumentPicker } from '../instrument/Keyboard'
import {
  currentKeys,
  keyCode,
  mismatch,
  rememberKeys,
  spanLabel,
  watchKeys,
  type Keys,
} from '../instrument/keyboard'
import { pairOptions, pauseMs } from './pair'
import './program.css'

type Props = { items: Score[]; actions: Actions }
type Selection = { first: Score; limit: number; pause: number; keys: Keys; actions: Actions }
const totalTime = (ms: number) => clock(Math.ceil(ms / 1000) * 1000)

// Fetch only full, free editions on the requested level. Candidate lookup
// never includes a favorite's title, edition ID, price or account details.
async function candidates(query: string, signal: AbortSignal) {
  const result: Score[] = []
  const seen = new Set<string>()
  let total = 0
  for (let page = 1; ; page++) {
    const data = await api<Schema['Catalog']>('/scores?' + query + '&page=' + page, {
      signal,
      credentials: 'omit',
      cache: 'no-store',
    })
    if (page === 1) total = data.total
    if (
      !Array.isArray(data.items) ||
      !Number.isSafeInteger(total) ||
      total < 0 ||
      data.total !== total ||
      data.items.length !== Math.min(total - result.length, 100)
    )
      throw new Error('Catalog changed')
    for (const s of data.items) {
      if (
        !s?.id ||
        seen.has(s.id) ||
        !Array.isArray(s.genres) ||
        typeof s.title !== 'string' ||
        typeof s.composer !== 'string' ||
        (s.arrangements != null && !Array.isArray(s.arrangements))
      )
        throw new Error('Invalid candidate')
      seen.add(s.id)
      result.push(s)
    }
    if (result.length === total) return result
  }
}

function Matches({ first, limit, keys, actions, query, pause }: Selection & { query: string }) {
  const [scores, setScores] = useState<Score[]>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const task = new AbortController()
    candidates(query, task.signal)
      .then((result) => {
        if (!task.signal.aborted) setScores(result)
      })
      .catch(() => {
        if (!task.signal.aborted) setFailed(true)
      })
    return () => task.abort()
  }, [query, attempt])
  if (failed)
    return (
      <div className="pair-empty">
        <p role="alert">Не удалось проверить каталог. Сохранённые ноты остались в избранном.</p>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setFailed(false)
            retry((n) => n + 1)
          }}
        >
          <RefreshCw aria-hidden />
          Повторить подбор
        </button>
      </div>
    )
  if (!scores)
    return (
      <p className="pair-empty" role="status">
        Ищем вторую пьесу…
      </p>
    )
  const options = pairOptions(first, scores, limit, keys, pause)
  if (!options.length)
    return (
      <p className="pair-empty" role="status">
        Для этой клавиатуры и времени подходящей пары пока нет. Увеличьте время или выберите другую первую
        пьесу.
      </p>
    )
  return (
    <section className="pair-choices" aria-label="Варианты второй пьесы">
      <h3>
        Вторая пьеса <span>Бесплатно · {levels[first.level]} уровень</span>
      </h3>
      {options.map(({ score, reason }) => {
        const slot = first.durationMs + pause + score.durationMs
        const title = first.title + ' и ' + score.title
        return (
          <article key={score.id} aria-label={score.title} className="pair-choice">
            <Cover n={score.cover} />
            <div className="pair-copy">
              <span>
                {score.composer} · {totalTime(score.durationMs)}
              </span>
              <h4>
                <button type="button" onClick={() => actions.open(score)}>
                  {score.title}
                </button>
              </h4>
              <p>{reason}</p>
              <div className="pair-time" aria-hidden="true">
                <i style={{ width: (100 * first.durationMs) / limit + '%' }} />
                <i style={{ width: (100 * pause) / limit + '%' }} />
                <i style={{ width: (100 * score.durationMs) / limit + '%' }} />
              </div>
              <div className="pair-sum">
                <b>
                  {pause ? 'С паузой' : 'Вместе'} {totalTime(slot)}
                </b>{' '}
                · запас {clock(limit - slot)}
              </div>
            </div>
            <div className="pair-actions">
              <PlaySelection actions={actions} title={title} items={[first, score]} label="Слушать пару" />
              <button type="button" className="link" onClick={() => actions.open(score)}>
                Открыть ноты
              </button>
            </div>
          </article>
        )
      })}
    </section>
  )
}

function Choices(props: Selection) {
  const { first, keys, limit, pause } = props
  // The catalog accepts whole seconds. Round up for discovery, then
  // pairOptions enforces the actual time limit in milliseconds.
  const seconds = Math.ceil((limit - first.durationMs - pause) / 1000)
  const problem = !first.keyboard
    ? 'Для первой пьесы пока неизвестен диапазон. Выберите другую.'
    : mismatch(first.keyboard, keys)
      ? 'Первая пьеса выходит за диапазон ' + spanLabel(keys) + '. ' + mismatch(first.keyboard, keys) + '.'
      : seconds < 1
        ? 'Для второй пьесы не осталось времени. Увеличьте время выступления или смените первую пьесу.'
        : ''
  if (problem)
    return (
      <p className="pair-empty" role="status">
        {problem}
      </p>
    )
  const query = new URLSearchParams({
    level: String(first.level),
    maxPrice: '0',
    complete: 'true',
    keys: keyCode(keys),
    maxDuration: String(seconds),
    limit: '100',
    sort: 'asc',
  }).toString()
  return <Matches key={query} query={query} {...props} />
}

function Planner({ items, actions, expanded }: Props & { expanded: boolean }) {
  const [selected, select] = useState(items[0].id)
  const first = items.find((s) => s.id === selected) ?? items[0]
  const [minutes, setMinutes] = useState(() =>
    first.durationMs <= 105000 ? 3 : first.durationMs <= 225000 ? 5 : 10,
  )
  const [pause, setPause] = useState(pauseMs)
  const [keys, setKeys] = useState(currentKeys)
  useEffect(() => watchKeys(setKeys), [])
  if (!expanded) return null
  const titles = new Set(items.map((item) => item.title))
  return (
    <div className="pair-planner">
      <div className="pair-controls">
        <label>
          <Music2 size={16} aria-hidden />
          Первая пьеса
          <select value={first.id} onChange={(e) => select(e.target.value)}>
            {items.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
                {titles.size !== items.length && ' · ' + levels[s.level] + ' · ' + s.composer}
              </option>
            ))}
          </select>
        </label>
        <span className="pair-first">
          {first.composer} · {levels[first.level]} уровень · {totalTime(first.durationMs)}
          {!first.owned && ' · В плеере только превью'}
        </span>
        <div className="pair-duration">
          <label>
            <Clock3 size={16} aria-hidden />
            Время
            <select
              aria-label="Время выступления"
              value={minutes}
              onChange={(e) => setMinutes(+e.target.value)}
            >
              {Array.from({ length: 15 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1} мин
                </option>
              ))}
            </select>
          </label>
          <label>
            Пауза
            <select
              aria-label="Пауза между пьесами"
              value={pause}
              onChange={(e) => setPause(+e.target.value)}
            >
              <option value="0">Без паузы</option>
              <option value="15000">15 сек</option>
              <option value="30000">30 сек</option>
              <option value="60000">1 мин</option>
            </select>
          </label>
        </div>
        <InstrumentPicker value={keys} change={rememberKeys} />
        <p>
          Время рассчитано по полным записям.
          {pause > 0 && ' Пауза между пьесами учитывается только в расчёте.'}
        </p>
      </div>
      <Choices actions={actions} first={first} limit={minutes * 60000} pause={pause} keys={keys} />
    </div>
  )
}

export default function Program({ items, actions }: Props) {
  const [expanded, show] = useState(false)
  const id = useId()
  const playable = items.filter((s) => s.state === 'published' && !s.excerpt && s.durationMs > 0)
  if (!playable.length) return null
  return (
    <section className="pair-program" aria-label="Программа выступления">
      <button
        type="button"
        className="pair-toggle"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => show(!expanded)}
      >
        <Tickets aria-hidden size={22} />
        <span>Подобрать вторую пьесу</span>
        <small>Программа выступления</small>
        <ChevronDown aria-hidden size={19} />
      </button>
      <div id={id} hidden={!expanded}>
        <Planner items={playable} actions={actions} expanded={expanded} />
      </div>
    </section>
  )
}
