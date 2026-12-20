import { useState, useRef, useEffect, useCallback, type ReactNode } from 'react'
import {
  Play,
  Pause,
  X,
  Volume2,
  VolumeX,
  LoaderCircle,
  RotateCcw,
  SkipBack,
  SkipForward,
  ListMusic,
} from 'lucide-react'
import type { Queue } from './Listening'
import { usePlayer } from './player'
import { PracticePanel } from './player/PracticePanel'
import { Hands } from './player/Hands'
import { shortest, speeds, validSegment, type Practice } from './player/practice'
import { mediaUrl, Cover, clock, levels, price, type Score } from './shared'
import { historyKey, rememberPlay, syncList } from './recent/listening'
import './previewEnd.css'

export function usePlayback(userId?: string, historyReady = true) {
  const { playClip, playAudition, ...p } = usePlayer()
  const [selected, setTrack] = useState<Score>()
  // The transport can stop itself at the end of a scene.
  const track = p.status === 'idle' ? undefined : selected
  // Admit each explicit start once, after samples load and the session is
  // known. Buffering, seeking and resuming cannot undo a deletion.
  const pending = useRef<string | undefined>(undefined)
  const cancelHistory = useCallback((ids?: string[]) => {
    if (!ids || (pending.current && ids.includes(pending.current))) pending.current = undefined
  }, [])
  useEffect(() => {
    window.addEventListener('storage', syncList)
    return () => window.removeEventListener('storage', syncList)
  }, [])
  const heard =
    p.status === 'playing' && !p.clipRange && !p.loop && track?.state === 'published' ? track.id : undefined
  useEffect(() => {
    if (historyReady && heard && pending.current === heard) {
      pending.current = undefined
      rememberPlay(historyKey(userId), heard)
    }
  }, [heard, userId, historyReady])
  const playing = p.status === 'playing' || p.status === 'loading'
  // An audition may use the very same media as the sheet on screen. Keep
  // the excerpt clock out of its page follower, practice and feedback tools.
  const matches = (s: Score) => track?.id === s.id && track.owned === s.owned
  const current = (s: Score) => !p.clipRange && matches(s)
  const currentClip = (s: Score) => !!p.clipRange && matches(s)
  const start = (s: Score) => {
    p.stop()
    pending.current = s.id
    setTrack(s)
    void p.play(mediaUrl(s, s.owned ? 'full.json' : 'preview.json'))
  }
  const practice = (s: Score, segment: Practice) => {
    if (!s.owned) return
    pending.current = undefined
    setTrack(s)
    void p.play(mediaUrl(s, 'full.json'), segment)
  }
  const startAt = (s: Score, ms: number, source?: 'page') => {
    if (!s.owned || !Number.isInteger(ms) || ms < 0 || ms >= s.durationMs) return
    pending.current = s.id
    setTrack(s)
    void p.playFrom(mediaUrl(s, 'full.json'), ms, source)
  }
  const clip = (s: Score, start: number, end: number) => {
    if (!s.owned || !validSegment({ start, end }, s.durationMs)) return
    pending.current = undefined
    setTrack(s)
    void playClip(mediaUrl(s, 'full.json'), start, end)
  }
  const audition = (s: Score) => {
    const end = auditionLength(s)
    if (!validSegment({ start: 0, end }, s.owned ? s.durationMs : s.previewMs)) return
    pending.current = undefined
    setTrack(s)
    void playAudition(mediaUrl(s, s.owned ? 'full.json' : 'preview.json'), end)
  }
  const toggle = (s: Score) => {
    if (!p.clipRange && current(s) && playing) {
      p.pause()
      return
    }
    if (!current(s) || p.status !== 'paused') pending.current = s.id
    setTrack(s)
    void p.play(mediaUrl(s, s.owned ? 'full.json' : 'preview.json'))
  }
  const stopTransport = p.stop
  const stop = useCallback(() => {
    pending.current = undefined
    stopTransport()
    setTrack(undefined)
  }, [stopTransport])
  return {
    ...p,
    track,
    playing,
    toggle,
    stop,
    current,
    currentClip,
    start,
    startAt,
    clip,
    audition,
    practice,
    userId,
    historyReady,
    cancelHistory,
  }
}
export const auditionLength = (s: Score) => Math.min(12_000, s.owned ? s.durationMs : s.previewMs)
export type Playback = ReturnType<typeof usePlayback>

export function PlayButton({ s, p, title = s.title }: { s: Score; p: Playback; title?: string }) {
  const current = !p.clipRange && p.current(s)
  const playing = current && p.playing
  const label = playing ? 'Пауза' : current && p.status === 'error' ? 'Повторить' : 'Слушать'
  return (
    <button
      type="button"
      className="play"
      title={label}
      aria-label={label + ' — ' + title}
      onClick={() => p.toggle(s)}
    >
      {current && p.status === 'loading' ? (
        <LoaderCircle className="spin" />
      ) : playing ? (
        <Pause fill="currentColor" />
      ) : (
        <Play className="triangle" fill="currentColor" />
      )}
    </button>
  )
}
export function Mute({ p }: { p: Playback }) {
  const [prevVolume, setPrevVolume] = useState(0.75)
  return (
    <button
      type="button"
      className="icon"
      aria-label={p.volume ? 'Выключить звук' : 'Включить звук'}
      onClick={() => {
        if (p.volume) {
          setPrevVolume(p.volume)
          p.setVolume(0)
        } else p.setVolume(prevVolume)
      }}
    >
      {p.volume ? <Volume2 /> : <VolumeX />}
    </button>
  )
}
interface PlayerProps {
  p: Playback
  score: Score
  inline?: boolean
  queue?: Queue
  open?: (score: Score) => void
  favorite?: ReactNode
}
export function PlayerBar({ p, score, inline = false, queue, open, favorite }: PlayerProps) {
  const isCurrent = p.current(score)
  const ms = (isCurrent && p.duration) || (score.owned ? score.durationMs : score.previewMs)
  const current = isCurrent ? p.position : 0
  const practiceUser = p.userId ?? 'guest'
  const loop = isCurrent ? p.loop : undefined
  const from = loop?.start ?? 0
  const to = loop?.end ?? ms
  const percent = (100 * (current - from)) / Math.max(to - from, 1)
  // The queue advances on 'ended'. Never flash a price between two tracks
  // or when someone simply dragged a paused playhead to the last second.
  const list = queue?.current
  const previewPrice =
    !inline &&
    isCurrent &&
    p.status === 'ended' &&
    !score.owned &&
    score.price > 0 &&
    score.state === 'published' &&
    (!list || list.index === list.items.length - 1)
      ? price(score.price)
      : undefined
  return (
    <section
      aria-label="MIDI-плеер"
      className={inline ? 'player inline' : 'player floating'}
      data-queue={!!queue?.current}
    >
      <div className="transport">
        {!inline && (
          <button
            type="button"
            className="now"
            aria-label={'Открыть ноты — ' + score.title}
            aria-description={previewPrice && 'Превью завершено. Цена нот ' + previewPrice}
            onClick={() => open?.(score)}
          >
            <Cover n={score.cover} />
            <span className="now-meta">
              <b>{score.title}</b>
              {previewPrice ? (
                <span className="preview-end">
                  <span>Открыть ноты</span>
                  <strong>{previewPrice}</strong>
                </span>
              ) : (
                <span>{score.composer}</span>
              )}
            </span>
          </button>
        )}
        {favorite}
        {queue?.current && (
          <button
            className="icon prev"
            aria-label="Предыдущая пьеса"
            disabled={!queue.current.index}
            onClick={() => queue.skip(-1)}
          >
            <SkipBack />
          </button>
        )}
        <PlayButton s={score} p={p} />
        {queue?.current && (
          <button
            className="icon next"
            aria-label="Следующая пьеса"
            disabled={queue.current.index === queue.current.items.length - 1}
            onClick={() => queue.skip(1)}
          >
            <SkipForward />
          </button>
        )}
        <div className="timeline">
          <div className="time">
            {p.clipRange && p.track ? (
              <button
                type="button"
                className="link theme-stop"
                onClick={p.stop}
                aria-label="Остановить сравнение"
              >
                Стоп · {levels[p.track.level]}
              </button>
            ) : (
              <span>
                {isCurrent && p.status === 'loading'
                  ? 'Загрузка рояля…'
                  : isCurrent && p.handRest
                    ? p.hand === 'left'
                      ? 'Пауза левой руки'
                      : 'Пауза правой руки'
                    : isCurrent && p.duet
                      ? 'Дуэт · такты ' + p.duet.cue.label
                      : loop
                        ? 'Повтор A–B'
                        : score.owned
                          ? 'Рояль'
                          : 'Рояль · Превью'}
              </span>
            )}
            <span>
              {clock(current)} / {clock(to)}
            </span>
          </div>
          <input
            aria-label="Позиция"
            aria-valuetext={clock(current) + ' из ' + clock(to)}
            title="Перемотка"
            type="range"
            min={from}
            max={to}
            step="1"
            value={current}
            disabled={!isCurrent || !p.duration}
            style={{ backgroundSize: percent + '% 5px, 100% 5px' }}
            onChange={(e) => p.seek(+e.target.value)}
            onKeyDown={(e) => {
              if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
                e.preventDefault()
                p.seek(current + (e.key === 'ArrowRight' ? 1 : -1) * 1000)
              }
            }}
          />
        </div>
        <button
          type="button"
          className="icon restart"
          title="К началу"
          aria-label="К началу"
          disabled={!isCurrent || !p.duration}
          onClick={() => p.seek(from)}
        >
          <RotateCcw />
        </button>
        <select
          aria-label="Скорость"
          value={p.speed}
          disabled={!!p.clipRange}
          title={p.clipRange ? 'Во время сравнения звучит исходный темп' : undefined}
          onChange={(e) => p.setSpeed(+e.target.value)}
        >
          {speeds.map((x) => (
            <option key={x} value={x}>
              {String(x).replace('.', ',')}×
            </option>
          ))}
        </select>
        <div className="volume">
          <Mute p={p} />
          <input
            aria-label="Громкость"
            aria-valuetext={Math.round(p.volume * 100) + ' %'}
            type="range"
            value={p.volume}
            min={0}
            max={1}
            step={0.01}
            style={{ backgroundSize: p.volume * 100 + '% 5px, 100% 5px' }}
            onChange={(e) => p.setVolume(+e.target.value)}
          />
        </div>
        {queue?.current && (
          <button className="queue-link" aria-label="Очередь прослушивания" onClick={() => queue.show(true)}>
            <ListMusic size={19} />
            <span>
              {queue.current.index + 1} / {queue.current.items.length}
            </span>
          </button>
        )}
        {!inline && (
          <button type="button" className="icon closeplayer" aria-label="Закрыть плеер" onClick={p.stop}>
            <X />
          </button>
        )}
      </div>
      {inline && <Hands score={score} p={p} />}
      {inline && score.owned && ms >= shortest && (
        <PracticePanel key={practiceUser + score.id} p={p} score={score} userId={practiceUser} />
      )}
      {isCurrent && p.error && (
        <p role="alert" className="error">
          {p.error}
        </p>
      )}
    </section>
  )
}
