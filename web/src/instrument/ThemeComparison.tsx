import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, ChevronDown, Headphones, LoaderCircle, Play, Repeat2, Square } from 'lucide-react'
import type { Playback } from '../Playback'
import { api, levels, type Schema, type Score } from '../shared'
import { matchThemes, themeVersions } from './themes'
import './themes.css'

interface Props {
  score: Score
  choose: (id: string) => void
  p: Playback
}

export function ThemeComparison(props: Props) {
  const [open, show] = useState(false)
  const versions = themeVersions(props.score)
  if (versions.length < 2) return null
  const ids = versions.map((v) => v.edition.id).join(',')
  return (
    <section className="theme-compare" aria-label="Сравнение на слух">
      <button
        className="theme-title"
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (open && props.p.clipRange) props.p.stop()
          show(!open)
        }}
      >
        <Headphones size={18} />
        <strong>Одна тема на слух</strong>
        <span>{versions[0].family === 13 ? '8 тактов' : '4 такта'}</span>
        <ChevronDown size={16} />
      </button>
      {open && <ThemeSamples key={ids} {...props} ids={ids} />}
    </section>
  )
}

function ThemeSamples({ score, p, choose, ids }: Props & { ids: string }) {
  const [items, receive] = useState<Score[] | null>()
  const [attempt, retry] = useState(0)
  const account = p.userId ?? 'guest'
  useEffect(() => {
    const request = new AbortController()
    const { signal } = request
    const params = new URLSearchParams({
      ids,
      maxPrice: '0',
      sort: 'selection',
      limit: String(ids.split(',').length),
    })
    api<Schema['Catalog']>('/scores?' + params, {
      signal,
      headers: { 'X-Piano-Account': account },
      cache: 'no-store',
    })
      .then((data) => {
        if (!signal.aborted) receive(data.items)
      })
      .catch(() => {
        if (!signal.aborted) receive(null)
      })
    return () => request.abort()
  }, [ids, account, attempt])

  if (items === undefined) return <p role="status">Подбираем фрагменты…</p>
  const samples = matchThemes(score, items ?? [])
  if (samples.length < 2 || !samples.some((s) => s.score.id === score.id))
    return (
      <div className="theme-message" role="status">
        <span>
          {items ? 'Для сравнения нужны две доступные версии.' : 'Не удалось проверить доступные версии.'}
        </span>
        <button
          className="link"
          type="button"
          onClick={() => {
            receive(undefined)
            retry((n) => n + 1)
          }}
        >
          Проверить ещё раз
        </button>
      </div>
    )
  return <ThemeDeck samples={samples} score={score} p={p} open={(s) => choose(s.id)} />
}

type Deck = {
  p: Playback
  samples: ReturnType<typeof matchThemes>
  open: (s: Score) => void
  score?: Score
}

export function JournalThemes({
  items,
  p,
  open,
  guide,
}: Pick<Deck, 'p' | 'open'> & { items: Score[]; guide?: ReactNode }) {
  // The article already fetched the exact editions. Reuse that publication
  // snapshot for its listening exercise and the score links underneath.
  const first = items.find((s) => themeVersions(s).length >= 2)
  const samples = first ? matchThemes(first, items) : []
  if (samples.length < 2) return null
  return (
    <section className="theme-compare journal-themes" aria-label="Сравнение на слух">
      <h2>
        <Headphones size={22} />
        Одна тема на слух
      </h2>
      {guide ?? <p>Послушайте одни и те же четыре такта без вступления. Когда бас встречается с мелодией?</p>}
      <ThemeDeck samples={samples} p={p} open={open} />
    </section>
  )
}

function ThemeDeck({ samples, score, p, open }: Deck) {
  const [picked, pick] = useState(score?.id)
  const chosen = samples.find((sample) => sample.score.id === picked) ?? samples[0]
  const current = p.currentClip(chosen.score)
  const playing = current && p.playing
  const progress = playing
    ? Math.min(1, Math.max(0, (p.position - chosen.start) / (chosen.end - chosen.start)))
    : 0
  const inSheet = score?.id === chosen.score.id
  const repeating =
    inSheet &&
    p.current(chosen.score) &&
    p.loop?.example === true &&
    p.loop.start === chosen.start &&
    p.loop.end === chosen.end
  return (
    <div className="theme-body">
      <div className="theme-options" role="group" aria-label="Слушать одну тему в разных версиях">
        {samples.map((sample) => {
          const active = sample.score.id === chosen.score.id
          const busy = active && playing
          const loading = busy && p.status === 'loading'
          const Icon = loading ? LoaderCircle : busy ? Square : Play
          const level = levels[sample.score.level]
          return (
            <button
              key={sample.score.id}
              type="button"
              className="theme-sample"
              aria-pressed={busy}
              data-selected={active}
              aria-label={(busy ? 'Остановить тему' : 'Слушать тему') + ' · ' + level}
              onClick={() => {
                if (busy) {
                  p.stop()
                  return
                }
                pick(sample.score.id)
                p.clip(sample.score, sample.start, sample.end)
              }}
            >
              <span>
                <Icon
                  className={loading ? 'spin' : undefined}
                  size={13}
                  fill={loading ? 'none' : 'currentColor'}
                  aria-hidden
                />
                {level}
              </span>
              <small>
                {Math.round((sample.end - sample.start) / 1000)} с{sample.score.excerpt ? ' · фрагмент' : ''}
              </small>
              {active && <i aria-hidden style={{ transform: 'scaleX(' + progress + ')' }} />}
            </button>
          )
        })}
      </div>
      <p aria-live="polite">{chosen.hint}</p>
      {current && p.error && (
        <p className="error" role="alert">
          {p.error}
        </p>
      )}
      <div className="theme-actions">
        <span>
          {score
            ? 'В нотах · ' + levels[score.level]
            : chosen.score.excerpt
              ? 'Учебный фрагмент'
              : 'Полная пьеса'}
        </span>
        {inSheet && repeating ? (
          <button type="button" className="link" onClick={p.endPractice}>
            <Square size={13} fill="currentColor" /> Завершить повтор
          </button>
        ) : inSheet ? (
          <button
            type="button"
            className="link"
            onClick={() =>
              p.practice(chosen.score, { start: chosen.start, end: chosen.end, example: true, speed: 0.75 })
            }
          >
            <Repeat2 size={15} />
            Разучить на 0,75×
          </button>
        ) : (
          <button type="button" className="link" onClick={() => open(chosen.score)}>
            Открыть ноты · {levels[chosen.score.level]} <ArrowRight size={15} />
          </button>
        )}
      </div>
    </div>
  )
}
