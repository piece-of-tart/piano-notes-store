import { useEffect, useRef, useState } from 'react'
import { Check, LoaderCircle, Play, Square, ArrowRight } from 'lucide-react'
import { api, clock, Cover, levels, price, type Schema, type Score } from '../shared'
import { genres, type Genre } from '../genres'
import { auditionLength, Mute, type Playback } from '../Playback'
import { shortest } from '../player/practice'
import { applyLabel, moodContext, moodQuery, moods, type Mood } from './moods'
import './mood.css'

interface Props {
  query: string
  genre: Genre | ''
  second: Genre | ''
  p: Playback
  apply: (first: Genre, next: Genre | '') => void
  open: (s: Score) => void
}

export default function MoodPicker({ query, genre, second, p, apply, open }: Props) {
  const context = moodContext(genre, second)
  const [keep, setKeep] = useState<Genre | ''>('')
  const fixed = context.fixed || keep
  const path = moodQuery(query, fixed)
  return (
    <section className="mood-picker">
      <h2>По настроению</h2>
      {context.choose && genre && second ? (
        <div className="mood-keep">
          <p>К настроению можно добавить один жанр. Какой оставить?</p>
          {[genre, second].map((tag) => (
            <button
              type="button"
              className="secondary"
              key={tag}
              aria-pressed={keep === tag}
              onClick={() => setKeep(tag)}
            >
              {genres[tag]}
            </button>
          ))}
        </div>
      ) : (
        <p>
          {fixed ? 'В подборке «' + genres[fixed] + '». ' : ''}Выберите настроение и послушайте начало пьесы.
        </p>
      )}
      {(!context.choose || keep) && (
        <Samples
          key={path}
          path={path}
          p={p}
          open={open}
          active={context.active}
          fixed={fixed}
          select={(tag) => (fixed && !context.reverse ? apply(fixed, tag) : apply(tag, fixed))}
        />
      )}
    </section>
  )
}

function Samples({
  path,
  p,
  active,
  fixed,
  open,
  select,
}: Pick<Props, 'p' | 'open'> & {
  path: string
  active: Genre | ''
  fixed: Genre | ''
  select: (tag: Mood) => void
}) {
  const [result, setResult] = useState<Schema['Catalog']>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [choice, setChoice] = useState<Genre | ''>(active)
  const started = useRef(false)
  const { stop } = p
  useEffect(
    () => () => {
      if (started.current) stop()
    },
    [stop],
  )
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void api<Schema['Catalog']>('/scores?' + path, {
      signal,
      cache: 'no-store',
      headers: { 'X-Piano-Account': p.userId ?? 'guest' },
    })
      .then((data) => {
        if (!data.genreCounts || !data.moodExamples) throw new Error('В ответе нет примеров.')
        if (!signal.aborted) setResult(data)
      })
      .catch((e) => {
        if (!signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [path, p.userId, attempt])

  if (error)
    return (
      <p className="error" role="alert">
        {error}{' '}
        <button
          className="link"
          type="button"
          onClick={() => {
            setError('')
            setAttempt(attempt + 1)
          }}
        >
          Повторить
        </button>
      </p>
    )
  if (!result) return <p role="status">Подбираем музыку…</p>
  const counts = result.genreCounts!
  const scores = result.moodExamples!
  const available = moods.filter(({ tag }) => tag !== fixed && counts[tag] > 0 && scores[tag])
  if (!available.length)
    return (
      <p role="status">
        С этими фильтрами нет пьес для подбора по настроению. Попробуйте убрать одно из условий.
      </p>
    )
  const mood = available.find(({ tag }) => tag === choice) ?? available[0]
  const score = scores[mood.tag]
  const end = auditionLength(score)
  const current = !!p.clipRange?.audition && p.currentClip(score)
  const playing = current && p.playing
  const loading = playing && p.status === 'loading'
  const failed = current && p.status === 'error'
  const label = playing ? 'Остановить' : failed ? 'Повторить' : 'Слушать'
  return (
    <>
      <div className="mood-grid" role="group" aria-label="Настроение">
        {available.map(({ tag, art }) => (
          <button
            type="button"
            key={tag}
            aria-pressed={mood.tag === tag}
            onClick={() => {
              if (tag === mood.tag) return
              if (current) stop()
              setChoice(tag)
            }}
          >
            <span className="mood-picture">
              <Cover n={art} />
              {mood.tag === tag && <Check size={18} aria-hidden />}
            </span>
            <span>
              {genres[tag]} <small>{counts[tag]}</small>
            </span>
          </button>
        ))}
      </div>
      <section className="mood-sample" aria-label="Музыкальный пример">
        <div className="mood-track">
          <button
            type="button"
            className="mood-play"
            disabled={end < shortest}
            aria-label={label + ' — ' + score.title}
            onClick={() => {
              if (playing) return stop()
              started.current = true
              p.audition(score)
            }}
          >
            {loading ? (
              <LoaderCircle className="spin" />
            ) : playing ? (
              <Square size={17} fill="currentColor" />
            ) : (
              <Play size={21} fill="currentColor" />
            )}
          </button>
          <div aria-live="polite" aria-atomic="true">
            <h3>{score.title}</h3>
            <p>
              {score.composer} · {levels[score.level]}
              {score.excerpt && ' · Учебный фрагмент'} ·{' '}
              {score.price === 0 ? 'Бесплатно' : score.owned ? 'Доступно' : price(score.price)}
            </p>
          </div>
        </div>
        <div className="mood-time">
          <span>{loading ? 'Загрузка…' : score.owned ? 'Начало' : 'Превью'}</span>
          <progress value={current ? p.position : 0} max={Math.max(1, end)} aria-label="Прослушано" />
          <span>
            {clock(current ? p.position : 0)} / {clock(end)}
          </span>
          <Mute p={p} />
        </div>
        {end < shortest ? (
          <p>Для этой пьесы нет звукового примера.</p>
        ) : failed ? (
          <p role="alert">{p.error}</p>
        ) : (
          <p aria-live="polite">{mood.cue}</p>
        )}
      </section>
      <div className="mood-footer">
        <button type="button" className="link" onClick={() => open(score)}>
          Открыть ноты <ArrowRight aria-hidden />
        </button>
        <button type="button" className="primary" onClick={() => select(mood.tag)}>
          {applyLabel(counts[mood.tag])}
        </button>
      </div>
    </>
  )
}
