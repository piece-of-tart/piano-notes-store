import { useState } from 'react'
import { ArrowDown, ArrowUp, ListPlus, Trash2 } from 'lucide-react'
import { ShareLink } from '../ShareLink'
import type { Score } from '../shared'
import { LessonStep } from './LoopInfo'
import { lessonUrl, sharedStep } from './exercise'
import type { Practice } from './practice'

// Keep only snapshots of the public controls. The parent is keyed by account
// and edition, so leaving the score also discards the teacher's draft.
export function LessonBuilder({ score, candidate }: { score: Score; candidate?: Practice }) {
  const [steps, setSteps] = useState<Practice[]>([])
  const next = candidate && sharedStep(score, candidate)
  if (!next && !steps.length) return null
  const duplicate =
    next &&
    steps.some(
      (s) => s.start === next.start && s.end === next.end && s.speed === next.speed && s.hand === next.hand,
    )
  function move(index: number, position: number) {
    const updated = [...steps]
    updated.splice(position, 0, ...updated.splice(index, 1))
    setSteps(updated)
  }
  const url = steps.length >= 2 ? lessonUrl(location.origin, score, steps) : ''
  return (
    <div className="lesson-builder" role="group" aria-label="Составить план урока">
      {next && steps.length < 3 && (
        <button
          type="button"
          className="link lesson-add"
          disabled={!!duplicate}
          onClick={() => setSteps([...steps, next])}
        >
          <ListPlus size={17} /> {duplicate ? 'Уже в плане' : 'Добавить в план урока'}
        </button>
      )}
      {steps.length > 0 && (
        <div className="lesson-draft">
          <strong aria-live="polite">План урока · {steps.length} из 3</strong>
          <ol>
            {steps.map((step, i) => (
              <li key={i}>
                <span className="lesson-index">{i + 1}</span>
                <LessonStep id={score.id} step={step} />
                <div className="lesson-actions">
                  {steps.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="icon"
                        aria-label={'Поднять шаг ' + (i + 1)}
                        disabled={!i}
                        onClick={() => move(i, i - 1)}
                      >
                        <ArrowUp />
                      </button>
                      <button
                        type="button"
                        className="icon"
                        aria-label={'Опустить шаг ' + (i + 1)}
                        disabled={i === steps.length - 1}
                        onClick={() => move(i, i + 1)}
                      >
                        <ArrowDown />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="icon"
                    aria-label={'Удалить шаг ' + (i + 1)}
                    onClick={() => setSteps(steps.filter((_, n) => n !== i))}
                  >
                    <Trash2 />
                  </button>
                </div>
              </li>
            ))}
          </ol>
          {url ? (
            <ShareLink key={url} url={url} kind="lesson" />
          ) : (
            <p>Выберите другой фрагмент, темп или партию и добавьте второй шаг.</p>
          )}
          <p>Черновик исчезнет при закрытии нот. По ссылке передаются только настройки шагов.</p>
        </div>
      )}
    </div>
  )
}
