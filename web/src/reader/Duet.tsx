import { ArrowLeftRight, BookOpen, LoaderCircle, Pause, Play, RotateCcw, X } from 'lucide-react'
import type { Playback } from '../Playback'
import { duetExample, type DuetCue, type Duet as DuetState } from '../player/practice'
import type { Score } from '../shared'
import { beatAt } from './phrases'
import './duet.css'

// Each verified phrase has four bars of 3/4. Use the same MIDI clock as
// the scheduler, so a pause, tempo change or sample load also holds the pulse.
function Pulse({ beat }: { beat: number }) {
  return (
    <span className="duet-meter" aria-hidden="true">
      {[0, 1, 2, 3].map((bar) => (
        <span key={bar}>
          {[0, 1, 2].map((n) => (
            <i key={n} data-now={beat === bar * 3 + n} data-played={beat > bar * 3 + n} />
          ))}
        </span>
      ))}
    </span>
  )
}

export type DuetProps = {
  score: Score
  cue: DuetCue
  expanded: boolean
  partner: DuetState['hand']
  setPartner: (hand: DuetState['hand']) => void
  read?: () => void
}

export function duetHint(p: Playback) {
  if (p.status === 'error') return 'Попробуйте ещё раз'
  if (p.status === 'loading') return 'Готовим рояль…'
  if (!p.playing) return 'Пауза в дуэте'
  if (p.duet?.stage === 'play') return p.duet.hand === 'left' ? 'Играйте правой' : 'Играйте левой'
  return p.duet?.stage === 'ready' ? 'Приготовьтесь' : 'Слушайте обе руки'
}

export function Duet({ score, p, expanded, partner, setPartner, cue, read }: DuetProps & { p: Playback }) {
  const current = p.current(score)
  const duet = current ? p.duet : undefined
  const hand = duet?.hand ?? partner
  const phrase = duetExample(score.id, hand, duet ? p.speed : undefined, cue.first)
  if (!phrase || !score.owned || score.durationMs < phrase.end || (current && p.loop && !duet)) return null

  const right = hand === 'left'
  const play = right ? 'Сыграть правой под бас' : 'Сыграть левой под мелодию'
  const change = right ? 'Играть левой рукой' : 'Играть правой рукой'
  const ready = duet?.stage === 'ready'
  const loading = duet && p.status === 'loading'
  const failed = duet && p.status === 'error'
  const beat = beatAt(p.position, cue)
  const label = 'Дуэт · такты ' + cue.label
  const tempo = String(phrase.speed).replace('.', ',') + '×'
  const action = !duet
    ? play
    : failed
      ? 'Повторить запуск дуэта'
      : p.playing
        ? 'Приостановить дуэт'
        : 'Продолжить дуэт'
  return (
    <div role="group" aria-label={label} className="duet" data-stage={duet?.stage}>
      <button
        type="button"
        className="duet-start"
        aria-label={action}
        onClick={() => {
          if (!duet || failed) p.practice(score, phrase)
          else p.toggle(score)
        }}
      >
        <span className="duet-icon">
          {loading ? (
            <LoaderCircle className="spin" />
          ) : duet && p.playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </span>
        <span className="duet-text">
          {!duet && (
            <small>
              {label} · {tempo}
            </small>
          )}
          <strong aria-live="polite">{duet ? duetHint(p) : play}</strong>
          {duet && (
            <span className="duet-pulse">
              <Pulse beat={beat} />
              <small>
                {ready && p.playing
                  ? 'Ещё ' + (12 - beat) + (beat === 11 ? ' доля' : ' доли')
                  : 'Такт ' + (cue.first + Math.floor(beat / 3))}
              </small>
            </span>
          )}
        </span>
      </button>
      <div className="duet-options">
        <button
          type="button"
          className={duet ? 'icon' : 'duet-switch'}
          title={change}
          aria-label={change}
          onClick={() => {
            const next = right ? 'right' : 'left'
            setPartner(next)
            if (duet) p.practice(score, { ...phrase, hand: next })
          }}
        >
          <ArrowLeftRight />
          {!duet && (right ? 'Левой' : 'Правой')}
        </button>
        {duet && (
          <>
            <button
              type="button"
              className="icon"
              title="Снова с образцом"
              aria-label="Снова с образцом"
              onClick={() => p.practice(score, phrase)}
            >
              <RotateCcw />
            </button>
            <button
              type="button"
              className="icon"
              title="Завершить дуэт"
              aria-label="Завершить дуэт"
              onClick={p.endPractice}
            >
              <X />
            </button>
          </>
        )}
      </div>
      {!duet && !expanded && (
        <div className="duet-tip">
          <p>
            {cue.first === 3 ? 'Перейдите из 4-го такта в 5-й без паузы.' : 'Послушайте обе партии.'} На
            повторе рояль сыграет {right ? 'только бас' : 'только мелодию'}.
          </p>
          {read && !p.playing && !p.loop && !p.clipRange && (
            <button type="button" className="sight-open" aria-label="Чтение с листа" onClick={read}>
              <BookOpen size={16} /> С листа
            </button>
          )}
        </div>
      )}
      {failed && <p role="alert">{p.error}</p>}
    </div>
  )
}
