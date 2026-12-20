import { useEffect, useCallback, useRef, useState } from 'react'
import { ChevronDown, Pencil, Play, Repeat2, Trash2, X } from 'lucide-react'
import type { Playback } from '../Playback'
import { Cover, type Score } from '../shared'
import { ShareLink } from '../ShareLink'
import { canShareLesson, exerciseUrl } from './exercise'
import { LessonBuilder } from './LessonBuilder'
import { time } from './LoopInfo'
import { readEntry } from '../study/entries'
import {
  practiceChanged,
  practiceKey,
  readPractice,
  writePractice,
  shortest,
  type Practice,
  type Segment,
} from './practice'
import './practice.css'

function tempo(speed: number) {
  return String(speed).replace('.', ',') + '×'
}

// Only scan the active account's current library, never the entire storage.
export function ResumePractice({
  items,
  userId,
  resume,
}: {
  items: Score[]
  userId: string
  resume: (score: Score, segment: Practice) => void
}) {
  const latest = useCallback(() => {
    let result: { score: Score; segment: Practice; updated: number } | undefined
    for (const score of items) {
      const entry = readEntry(userId, score)
      if (!entry || entry.played) continue
      const segment = entry.loop
      if (segment && (!result || (segment.updatedAt ?? 0) > result.updated)) {
        result = { score, segment, updated: segment.updatedAt ?? 0 }
      }
    }
    return result
  }, [items, userId])
  const [last, setLast] = useState(latest)
  useEffect(() => {
    const refresh = () => setLast(latest())
    refresh()
    window.addEventListener('storage', refresh)
    window.addEventListener(practiceChanged, refresh)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener(practiceChanged, refresh)
    }
  }, [latest])
  if (!last) return null
  const { score, segment } = last
  return (
    <button
      className="resume-practice"
      type="button"
      aria-label={'Продолжить занятие — ' + score.title}
      onClick={() => resume(score, segment)}
    >
      <Cover n={score.cover} />
      <span className="resume-title">
        <small>Продолжить занятие</small>
        <strong>{score.title}</strong>
      </span>
      <span className="resume-loop">
        <Repeat2 size={17} /> {time(segment.start)} – {time(segment.end)} · {tempo(segment.speed)}
      </span>
      <span className="resume-play">
        <Play size={16} fill="currentColor" />
      </span>
    </button>
  )
}

function initial(position: number, duration: number): Segment {
  const start = Math.min(duration - shortest, Math.floor(position / 100) * 100)
  return { start, end: Math.min(duration, start + 10000) }
}

export function PracticePanel({ p, score, userId }: { p: Playback; score: Score; userId: string }) {
  const key = practiceKey(userId, score.id)
  const { durationMs } = score
  const current = p.current(score)
  const loop = current ? p.loop : undefined
  const [saved, setSaved] = useState(() => readPractice(key, durationMs))
  const [draft, setDraft] = useState<Segment>()
  const [warning, setWarning] = useState('')
  const { speed, duration } = p
  // Sharing or keeping a duet saves the accompaniment, including while
  // both parts are still audible in the first demonstration.
  const hand = (current && p.duet?.hand) || p.hand
  const started = p.status === 'playing' && duration === durationMs
  const previous = useRef<{ loop: Segment; speed: number; hand: typeof hand } | null>(null)

  const { endPractice } = p
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key && event.key !== key) return
      // Another tab replaced or removed this saved exercise. Do not write
      // the old loop back over that decision on the next speed change.
      if (loop && !loop.example) endPractice()
      setSaved(readPractice(key, durationMs))
      setWarning('')
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key, durationMs, loop, endPractice])

  useEffect(() => {
    // A linked exercise can be saved above the player without restarting it.
    function refresh() {
      setSaved(readPractice(key, durationMs))
    }
    window.addEventListener(practiceChanged, refresh)
    return () => window.removeEventListener(practiceChanged, refresh)
  }, [key, durationMs])

  useEffect(() => {
    // Neither editorial nor shared examples replace a personal loop implicitly.
    if (!loop || loop.example) return
    // A new loop must actually start. Pausing, waiting for samples or resuming
    // it must not change its date, but edits made while paused still count.
    const last = previous.current
    if (last?.loop === loop) {
      if (last.speed === speed && last.hand === hand) return
    } else if (!started) return
    previous.current = { loop, speed, hand }
    const value: Practice = { ...loop, speed, hand }
    setSaved(value)
    try {
      writePractice(key, value)
      setWarning('')
    } catch {
      setWarning('Не удалось сохранить занятие в браузере.')
    }
  }, [key, loop, speed, hand, started])

  function remove() {
    if (loop) p.endPractice()
    setDraft(undefined)
    try {
      writePractice(key)
      setSaved(undefined)
      setWarning('')
    } catch {
      setWarning('Не удалось удалить занятие из браузера.')
    }
  }

  function edit() {
    setDraft(loop ?? saved ?? initial(current ? p.position : 0, durationMs))
  }

  function mark(side: keyof Segment, ms: number) {
    if (!draft) return
    const point = Math.round(ms)
    // Moving either marker past the other moves its partner just enough
    // to leave a playable phrase, including near the end of the piece.
    if (side === 'start') {
      const start = Math.min(point, durationMs - shortest)
      setDraft({ start, end: Math.max(draft.end, start + shortest) })
    } else {
      const end = Math.max(point, shortest)
      setDraft({ start: Math.min(draft.start, end - shortest), end })
    }
  }

  const active = loop ? { ...loop, speed, hand } : saved
  const url =
    !draft && active && score.state === 'published' && (!loop || duration === durationMs)
      ? exerciseUrl(location.origin, score, active)
      : ''
  return (
    <div className="practice" role="group" aria-label="Занятие">
      {loop?.example === 'shared' ? (
        <button type="button" className="link practice-action" onClick={p.endPractice}>
          <X size={17} /> Выйти из упражнения
        </button>
      ) : loop?.example ? (
        <div className="practice-head">
          <button type="button" className="link practice-action" onClick={p.endPractice}>
            <X size={17} /> {p.duet ? 'Выйти из дуэта' : 'Выйти из примера'}
          </button>
          <button
            type="button"
            className="link practice-action"
            onClick={() => p.practice(score, { start: loop.start, end: loop.end, speed, hand })}
          >
            {saved ? 'Заменить моё занятие' : 'Сохранить для занятия'}
          </button>
        </div>
      ) : draft ? (
        <>
          <div className="practice-head">
            <strong>Границы фрагмента</strong>
            <button
              type="button"
              className="icon"
              aria-label="Отменить настройку"
              onClick={() => setDraft(undefined)}
            >
              <X />
            </button>
          </div>
          {(['start', 'end'] as const).map((side) => {
            const start = side === 'start'
            const label = start ? 'Начало' : 'Конец'
            return (
              <div className="practice-marker" key={side}>
                <span aria-hidden="true">{start ? 'A' : 'B'}</span>
                <input
                  aria-label={label + ' фрагмента'}
                  aria-valuetext={time(draft[side])}
                  title="Стрелки меняют границу на 0,1 с. Со Shift — на секунду."
                  type="range"
                  min={0}
                  max={durationMs}
                  step={1}
                  value={draft[side]}
                  onChange={(e) => mark(side, +e.target.value)}
                  onKeyDown={(e) => {
                    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                      e.preventDefault()
                      const sign = ['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 1
                      mark(
                        side,
                        Math.min(durationMs, Math.max(0, draft[side] + sign * (e.shiftKey ? 1000 : 100))),
                      )
                    }
                  }}
                />
                <b>{time(draft[side])}</b>
                {current && duration > 0 && (
                  <button
                    type="button"
                    className="link"
                    aria-label={label + ' в текущей позиции'}
                    onClick={() => mark(side, p.position)}
                  >
                    Здесь
                  </button>
                )}
              </div>
            )
          })}
          <div className="practice-head">
            <button
              type="button"
              className="primary"
              disabled={!!p.clipRange}
              onClick={() => {
                p.practice(score, { ...draft, speed, hand })
                setDraft(undefined)
              }}
            >
              <Repeat2 /> Повторять фрагмент
            </button>
            <small>
              Длина {time(draft.end - draft.start)} · {tempo(speed)}
            </small>
          </div>
        </>
      ) : active ? (
        <div className="practice-head">
          <button
            type="button"
            className="link practice-action"
            onClick={() => (loop ? p.endPractice() : p.practice(score, active))}
          >
            <Repeat2 />
            <span>
              {loop ? 'Выйти из повтора' : 'Продолжить занятие'}
              <small>
                {time(active.start)} – {time(active.end)} · {tempo(active.speed)}
              </small>
              {!loop && active.hand && active.hand !== 'both' && (
                <small>{active.hand === 'left' ? 'Левая рука' : 'Правая рука'}</small>
              )}
            </span>
          </button>
          <div className="practice-tools">
            <button
              type="button"
              className="icon"
              onClick={edit}
              title="Изменить фрагмент"
              aria-label="Изменить фрагмент"
            >
              <Pencil />
            </button>
            <button
              type="button"
              className="icon"
              onClick={remove}
              title="Удалить занятие"
              aria-label="Удалить занятие"
            >
              <Trash2 />
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="link practice-action" onClick={edit}>
          <Repeat2 /> Разучить фрагмент <ChevronDown />
        </button>
      )}
      {url && (
        <div className="exercise-share">
          <ShareLink key={url} url={url} kind="exercise" />
          {loop?.example === 'duet' && (
            <span>
              В занятии и по ссылке останется {hand === 'left' ? 'левая' : 'правая'} партия без показа.
            </span>
          )}
          {score.price > 0 && <span>Получателю ссылки понадобится доступ к этому изданию.</span>}
        </div>
      )}
      {canShareLesson(score) && (
        <LessonBuilder
          score={score}
          candidate={draft ? { ...draft, speed, hand } : url ? active : undefined}
        />
      )}
      {warning && <p role="status">{warning}</p>}
    </div>
  )
}
