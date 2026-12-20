import { clock } from '../shared'
import { duetCue, type Practice } from './practice'

export const time = (ms: number) => clock(ms) + ',' + Math.floor((ms % 1000) / 100)

function preciseTime(ms: number) {
  return (
    clock(ms) +
    (ms % 1000
      ? ',' +
        String(ms % 1000)
          .padStart(3, '0')
          .replace(/0+$/, '')
      : '')
  )
}

export function LessonStep({ id, step }: { id: string; step: Practice }) {
  const phrase = duetCue(id, step)
  const part = step.hand === 'left' ? 'Звучит левая' : step.hand === 'right' ? 'Звучит правая' : 'Обе руки'
  return (
    <span className="lesson-step">
      <b>{phrase ? 'Такты ' + phrase.label : preciseTime(step.start) + ' – ' + preciseTime(step.end)}</b>
      <span>
        {String(step.speed).replace('.', ',')}× · {part}
      </span>
    </span>
  )
}
export function LoopInfo({ loop }: { loop: Practice }) {
  return (
    <span className="loop-info">
      <span>
        {time(loop.start)} – {time(loop.end)}
      </span>
      <span>{String(loop.speed).replace('.', ',')}×</span>
      {loop.hand && (
        <span>
          {loop.hand === 'left' ? 'Левая рука' : loop.hand === 'right' ? 'Правая рука' : 'Обе руки'}
        </span>
      )}
    </span>
  )
}
