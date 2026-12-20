import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Pause, Play, X } from 'lucide-react'
import type { Technique } from './Technique'
import { mismatch, spanLabel, type Keys } from '../instrument/keyboard'
import type { Playback } from '../Playback'
import { levels, type Score } from '../shared'
import { useRevision } from '../study/entries'
import { LessonStep, LoopInfo } from './LoopInfo'
import { parseExercise, parseLesson } from './exercise'
import { duetCue, handForEdition, practiceKey, readPractice, writePractice, type Practice } from './practice'
import './exercise.css'

type Lesson = { steps: Practice[]; index: number; select: (position: number) => void }

export function useSharedExercise(score: Score, p: Playback, studio: boolean, technique?: Technique) {
  const [single, setSingle] = useState(() => (studio ? undefined : parseExercise(location.hash, score)))
  const [steps, setSteps] = useState(() => (studio ? undefined : parseLesson(location.hash, score)))
  const [index, setIndex] = useState(0)
  const exercise = steps === undefined ? single : (steps?.[index] ?? null)
  function select(position: number) {
    if (!steps?.[position] || position === index) return
    // Selecting another step must not start it or resume the previous loop.
    p.stop()
    setIndex(position)
  }
  function dismiss() {
    if (p.loop?.example === 'shared') p.stop()
    history.replaceState(history.state, '', location.pathname + location.search)
    setSingle(undefined)
    setSteps(undefined)
  }
  return {
    exercise,
    dismiss,
    lesson: steps && { steps, index, select },
    suggestedBar: (steps || technique) && exercise ? duetCue(score.id, exercise)?.first : undefined,
  }
}

type Props = {
  technique?: Technique
  techniqueOrigin?: string
  instrument: Keys
  exercise: Practice | null | undefined
  lesson?: Lesson | null
  score: Score
  p: Playback
  dismiss: () => void
  signIn?: () => void
}

export function SharedExercise({
  exercise,
  lesson,
  score,
  p,
  dismiss,
  signIn,
  technique,
  techniqueOrigin,
  instrument,
}: Props) {
  const region = useRef<HTMLElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (technique) region.current?.focus({ preventScroll: true })
  }, [technique])
  // Keep the way back even after the player dismisses the tip or chooses
  // another arrangement. Only the original free edition gets the exercise.
  const returnLink = techniqueOrigin && (
    <button ref={back} className="link" type="button" onClick={() => history.back()}>
      <ArrowLeft aria-hidden size={16} />К пьесе «{techniqueOrigin}»
    </button>
  )
  if (exercise === undefined) return returnLink || null
  function close() {
    dismiss()
    if (techniqueOrigin) requestAnimationFrame(() => back.current?.focus())
  }
  const passage = score.keyboard && mismatch(score.keyboard, instrument) ? technique?.keyboard : undefined
  const active = p.current(score) && p.loop?.example === 'shared'
  const playing = active && p.playing
  const trial = exercise && {
    start: exercise.start,
    end: exercise.end,
    speed: active ? p.speed : exercise.speed,
    hand: handForEdition(score.id, active ? p.hand : exercise.hand),
  }
  const title = technique
    ? 'Проба за инструментом · такты ' + technique.bars
    : lesson === undefined
      ? 'Упражнение по ссылке'
      : 'План урока'
  return (
    <section className="inbound" aria-label={title} ref={region} tabIndex={technique ? -1 : undefined}>
      <div className="inbound-heading">
        <strong>{title}</strong>
        <button
          type="button"
          className="icon"
          aria-label={lesson === undefined ? 'Закрыть упражнение' : 'Закрыть план урока'}
          onClick={close}
        >
          <X />
        </button>
      </div>
      {exercise && trial ? (
        <>
          {technique && <p>{technique.tip}</p>}
          {passage && (
            <p role="status">
              <strong>Для упражнения нужны {spanLabel(passage)}.</strong>{' '}
              {mismatch(passage, instrument) ||
                'На клавиатуре ' + spanLabel(instrument) + ' этих клавиш хватает'}
              .
            </p>
          )}
          {lesson ? (
            <div className="lesson-steps" role="group" aria-label="Выбрать шаг">
              {lesson.steps.map((step, i) => (
                <button
                  type="button"
                  key={i}
                  aria-pressed={i === lesson.index}
                  onClick={() => lesson.select(i)}
                >
                  <span className="lesson-index">{i + 1}</span>
                  <LessonStep id={score.id} step={i === lesson.index ? trial : step} />
                </button>
              ))}
            </div>
          ) : (
            <div className="inbound-settings">
              <span>{levels[score.level]}</span>
              <LoopInfo loop={trial} />
            </div>
          )}
          {score.owned ? (
            <div className="inbound-buttons">
              <button
                type="button"
                className="primary"
                onClick={() => (active ? p.toggle(score) : p.practice(score, exercise))}
              >
                {playing ? <Pause /> : <Play />}
                {playing
                  ? 'Пауза'
                  : lesson
                    ? (active ? 'Продолжить шаг ' : 'Слушать шаг ') + (lesson.index + 1)
                    : active
                      ? 'Продолжить упражнение'
                      : 'Попробовать упражнение'}
              </button>
              {active &&
                p.duration === score.durationMs &&
                (p.status === 'playing' || p.status === 'paused') && (
                  <SaveTrial key={lesson?.index} account={p.userId ?? 'guest'} score={score} trial={trial} />
                )}
            </div>
          ) : (
            <>
              <p>Для упражнения нужны полные ноты.</p>
              {signIn && (
                <button className="link" type="button" onClick={signIn}>
                  Войти в аккаунт
                </button>
              )}
            </>
          )}
          {p.current(score) && p.error && <p className="inbound-error">{p.error}</p>}
        </>
      ) : (
        <p role="status">
          {lesson === undefined
            ? 'Параметры упражнения не подходят к этому изданию.'
            : 'План не подходит к этому изданию.'}{' '}
          Попросите новую ссылку.
        </p>
      )}
      {returnLink}
    </section>
  )
}

function SaveTrial({ account, score, trial }: { account: string; score: Score; trial: Practice }) {
  const local = useRevision(account)
  const [error, setError] = useState(false)
  const snapshot = useMemo(() => {
    const key = practiceKey(local.account, score.id)
    try {
      const raw = localStorage.getItem(key)
      return { key, raw, saved: readPractice(key, score.durationMs, raw) }
    } catch {
      return undefined
    }
  }, [local, score.id, score.durationMs])
  const saved = snapshot?.saved
  const same =
    saved &&
    saved.start === trial.start &&
    saved.end === trial.end &&
    saved.speed === trial.speed &&
    saved.hand === trial.hand

  function save() {
    try {
      // Do not overwrite another tab's more recent exercise before showing the change.
      if (!snapshot || snapshot.raw !== localStorage.getItem(snapshot.key)) {
        local.refresh()
        setError(true)
        return
      }
      writePractice(snapshot.key, trial)
      setError(false)
    } catch {
      setError(true)
    }
  }
  return same ? (
    <span className="inbound-saved" role="status">
      <Check />В занятиях
    </span>
  ) : (
    <>
      <button className="link" type="button" onClick={save}>
        {snapshot?.raw ? 'Заменить мой повтор' : 'Сохранить для занятия'}
      </button>
      {error && (
        <span className="inbound-error" role="status">
          Не удалось сохранить повтор. Проверьте ваше занятие и доступ к хранилищу.
        </span>
      )}
    </>
  )
}
