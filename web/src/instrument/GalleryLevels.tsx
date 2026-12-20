import { useEffect, useRef, useState } from 'react'
import { ArrowRight, LoaderCircle, Pause, Play, Square, TriangleAlert } from 'lucide-react'
import { Difficulty } from '../shared/ScoreControls'
import { auditionLength, Mute, type Playback } from '../Playback'
import { api, clock, Cover, levels, price, type Schema, type Score } from '../shared'
import { shortest } from '../player/practice'
import { keyName } from '../tonality/keys'
import { currentKeys, mismatch, spanLabel, watchKeys } from './keyboard'
import { galleryVersions } from './galleryVersions'
import './galleryLevels.css'

interface Props {
  score: Score
  p: Playback
  open: (score: Score) => void
}

export default function GalleryLevels({ score, p, open }: Props) {
  const [items, setItems] = useState<Score[] | null>()
  const [attempt, retry] = useState(0)
  const [keys, setKeys] = useState(currentKeys)
  const [picked, pick] = useState<string>()
  const started = useRef(false)
  const { stop } = p
  const account = p.userId ?? 'guest'
  const ids = score.arrangements!.map((a) => a.id).join(',')
  useEffect(() => watchKeys(setKeys), [])
  useEffect(
    () => () => {
      if (started.current) stop()
    },
    [stop],
  )
  useEffect(() => {
    const request = new AbortController()
    const { signal } = request
    const params = new URLSearchParams({ ids, sort: 'selection', limit: '3' })
    void api<Schema['Catalog']>('/scores?' + params, {
      signal,
      cache: 'no-store',
      headers: { 'X-Piano-Account': account },
    })
      .then((data) => {
        if (!signal.aborted) setItems(data.items)
      })
      .catch(() => {
        if (!signal.aborted) setItems(null)
      })
    return () => request.abort()
  }, [ids, account, attempt])

  // A checkout in another tab can change access without changing the account.
  const paid = items?.some((item) => item.price > 0) ?? score.arrangements?.some((a) => a.price > 0)
  useEffect(() => {
    if (!paid) return
    const refresh = () => {
      if (started.current) {
        stop()
        started.current = false
      }
      setItems(undefined)
      retry((n) => n + 1)
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [paid, stop])

  const versions = galleryVersions(score, items ?? [])
  const selected = versions.find((row) => row.score.id === (picked ?? score.id)) ?? versions[0]
  const aligned = !!selected?.theme
  const canPlay = aligned || versions.some((row) => row.openings && auditionLength(row.score) >= shortest)
  const ongoing = !p.clipRange && p.playing && p.track
  return (
    <section className="gallery-levels">
      <header>
        <Cover n={score.cover} />
        <div>
          <p>{score.composer}</p>
          <h2>{score.title}</h2>
        </div>
      </header>
      {ongoing && (
        <button type="button" className="levels-ongoing link" onClick={p.pause}>
          <Pause size={15} aria-hidden /> <span>Пауза · {ongoing.title}</span>
        </button>
      )}
      {items === undefined ? (
        <p role="status">Загружаем издания…</p>
      ) : !selected ? (
        <div className="levels-retry">
          <p role="status">
            {items
              ? 'Для сравнения нужны две опубликованные версии. Обновите список.'
              : 'Не удалось проверить доступные версии.'}
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setItems(undefined)
              retry((n) => n + 1)
            }}
          >
            Проверить ещё раз
          </button>
        </div>
      ) : (
        <>
          <div className="levels-intro">
            <h3>{aligned ? 'Одна тема на слух' : 'Сравнить уровни'}</h3>
            {canPlay && <Mute p={p} />}
          </div>
          <p>
            Здесь собраны все уровни пьесы.{' '}
            {aligned
              ? 'Сравните одни и те же ' +
                (selected.theme?.family === 13 ? 'восемь тактов.' : 'четыре такта.')
              : canPlay
                ? 'Послушайте доступные отрывки.'
                : 'Для этих версий нет общего отрывка.'}
          </p>
          <div className="levels-list">
            {versions.map(({ score: item, original, theme, openings }) => {
              const level = levels[item.level]
              const problem = item.keyboard && mismatch(item.keyboard, keys)
              const current = p.currentClip(item)
              const playing = current && p.playing
              const loading = playing && p.status === 'loading'
              const start = theme?.start ?? 0
              const duration = theme ? theme.end - theme.start : auditionLength(item)
              const label = playing
                ? 'Остановить'
                : current && p.error
                  ? 'Повторить'
                  : theme
                    ? 'Слушать тему'
                    : 'Слушать начало'
              const active = item.id === selected.score.id
              return (
                <section key={item.id} aria-label={level} data-active={active}>
                  {(theme || openings) && duration >= shortest && (
                    <button
                      type="button"
                      className="level-play"
                      aria-label={label + ' · ' + level}
                      aria-pressed={playing}
                      onClick={() => {
                        if (playing) return p.stop()
                        pick(item.id)
                        started.current = true
                        if (theme) p.clip(item, theme.start, theme.end)
                        else p.audition(item)
                      }}
                    >
                      {loading ? (
                        <LoaderCircle className="spin" />
                      ) : playing ? (
                        <Square size={16} fill="currentColor" />
                      ) : (
                        <Play size={18} fill="currentColor" />
                      )}
                    </button>
                  )}
                  <div className="level-summary">
                    <div>
                      <Difficulty level={item.level} />
                      {item.id === score.id && <small>На карточке</small>}
                    </div>
                    <p>
                      {item.excerpt
                        ? 'Учебный фрагмент'
                        : !theme
                          ? 'Пьеса целиком'
                          : original
                            ? 'Оригинал целиком'
                            : 'Полная учебная версия'}{' '}
                      · {item.pages} стр. · {clock(item.durationMs)}
                    </p>
                    <p>
                      {[
                        item.tonality && keyName(item.tonality),
                        item.keyboard && spanLabel(item.keyboard),
                        !item.owned &&
                          (duration >= shortest
                            ? 'Превью ' + clock(item.previewMs)
                            : 'Без звукового примера'),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {problem && (
                      <p className="level-warning">
                        <TriangleAlert size={14} aria-hidden />
                        {problem} для {spanLabel(keys)}
                      </p>
                    )}
                  </div>
                  <div className="level-open">
                    <span>
                      {item.price === 0 ? 'Бесплатно' : item.owned ? 'Доступно' : price(item.price)}
                    </span>
                    <button
                      type="button"
                      className="link"
                      aria-label={'Открыть ноты · ' + level}
                      onClick={() => open(item)}
                    >
                      Ноты <ArrowRight aria-hidden />
                    </button>
                  </div>
                  {playing && (
                    <i
                      aria-hidden
                      style={{
                        transform:
                          'scaleX(' + Math.min(1, Math.max(0, (p.position - start) / duration)) + ')',
                      }}
                    />
                  )}
                </section>
              )
            })}
          </div>
          {p.currentClip(selected.score) && p.error ? (
            <p role="alert" className="error">
              {p.error}
            </p>
          ) : (
            selected.theme && (
              <p className="level-hint" aria-live="polite">
                {selected.theme.hint}
              </p>
            )
          )}
        </>
      )}
    </section>
  )
}
