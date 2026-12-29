import { useState } from 'react'
import { BookOpen, LoaderCircle, Play, Repeat2, Square, Volume2, VolumeX } from 'lucide-react'
import type { Actions } from '../Catalog'
import { demoId } from '../collections'
import { pageAt } from '../reader/pageCues'
import { clock, levels, type Score } from '../shared'
import { scene, type Story } from './articles'
import './scene.css'

const duration = 12000
const guesses = ['Старый друг', 'Незнакомец', 'Никого']
const quiet = [
  'Кто-то оставил дверь открытой для вас. Что вы сыграете вместе?',
  'Свет выдаёт, что в коридоре кто-то есть. Откуда мы это знаем, если ничего не слышно?',
  'Присмотритесь к пустой скамье. Рояль давно закрыли бы, если бы никто не собирался вернуться.',
]
type Key = (typeof scene)[number]['key']
interface SceneProps {
  story: Story
  items?: Score[]
  failed: boolean
  retry: () => void
  actions: Actions
}

export function Scene({ story, items, failed, retry, actions }: SceneProps) {
  const { p } = actions
  const [selected, select] = useState<Key>()
  // A guess belongs to this soundtrack, not to the underlying edition.
  // Leave the reader's choices in the article only, even when signed in.
  const [guessed, answer] = useState<Partial<Record<Key | 'quiet', number>>>({})
  const choices = scene.flatMap((cue) => {
    const score = items?.find((s) => s.id === demoId(cue.edition))
    if (
      !score?.owned ||
      score.state !== 'published' ||
      score.price !== 0 ||
      score.durationMs < cue.start + duration
    )
      return []
    return [{ ...cue, score }]
  })
  const chosen = choices.find((c) => c.key === selected)
  const current = chosen && p.currentClip(chosen.score)
  const playing = current && p.playing
  const error = current && p.status === 'error'
  const loading = playing && p.status === 'loading'
  const elapsed = playing && chosen ? Math.max(0, p.position - chosen.start) : 0
  const variant = chosen?.key ?? 'quiet'
  const guess = guessed[variant]
  const revealed = guess !== undefined
  return (
    <section className="scene" aria-labelledby="scene-title">
      <div className="scene-title">
        <span>
          Кино <i>·</i> {duration / 1000} секунд на фрагмент
        </span>
        <h1 id="scene-title">{story.title}</h1>
        <p>{story.lead}</p>
      </div>
      <div className="scene-screen">
        <img src="/journal/door.webp" width="1200" height="800" alt={story.alt} />
        <div className="scene-timeline" aria-hidden="true">
          <div style={{ width: Math.min(100, (elapsed / duration) * 100) + '%' }} />
        </div>
        <div className="scene-deck">
          <div role="group" aria-label="Музыка к кадру" className="scene-tracks">
            <button
              type="button"
              aria-pressed={!chosen && !p.playing}
              onClick={() => {
                p.stop()
                select(undefined)
              }}
            >
              <VolumeX size={17} aria-hidden />
              Тишина
            </button>
            {choices.map((choice) => {
              const active = chosen === choice
              const Icon = active && loading ? LoaderCircle : active && playing ? Square : Play
              return (
                <button
                  key={choice.key}
                  type="button"
                  aria-pressed={active && Boolean(playing)}
                  data-picked={active}
                  aria-label={(active && playing ? 'Остановить' : 'Слушать') + ' вариант ' + choice.key}
                  onClick={() => {
                    if (active && playing) {
                      p.stop()
                      return
                    }
                    select(choice.key)
                    p.clip(choice.score, choice.start, choice.start + duration)
                  }}
                >
                  <Icon
                    size={15}
                    className={active && loading ? 'spin' : undefined}
                    fill={active && loading ? 'none' : 'currentColor'}
                    aria-hidden
                  />
                  {choice.key}
                </button>
              )
            })}
          </div>
          {items && choices.length > 0 && (
            <span className="scene-clock" aria-hidden="true">
              {clock(elapsed)} / {clock(duration)}
            </span>
          )}
        </div>
        {failed ? (
          <button className="scene-retry" type="button" onClick={retry}>
            Загрузить фрагменты ещё раз
          </button>
        ) : !items ? (
          <span role="status">Загружаем варианты…</span>
        ) : (
          choices.length < scene.length && (
            <span role="status">
              {choices.length ? 'Часть записей сейчас недоступна.' : 'Записи сейчас недоступны.'}
            </span>
          )
        )}
        {error && <span role="alert">{p.error}</span>}
        {playing && p.volume === 0 && (
          <button type="button" className="scene-retry" onClick={() => p.setVolume(0.75)}>
            <Volume2 size={16} />
            Включить звук
          </button>
        )}
      </div>
      <div className="scene-guess">
        <div role="group" aria-label="Кто за дверью?" className="scene-options">
          {guesses.map((name, index) => (
            <button
              key={name}
              type="button"
              aria-pressed={guess === index}
              onClick={() => answer({ ...guessed, [variant]: index })}
            >
              {name}
            </button>
          ))}
        </div>
        <div aria-live="polite">
          {revealed ? (
            <div className="scene-take">
              <p>
                {guess >= 0
                  ? (chosen?.replies ?? quiet)[guess]
                  : 'Теперь выберите свой сюжет или послушайте другой вариант.'}
              </p>
            </div>
          ) : (
            <div className="scene-prompt">
              {chosen ? (
                <>
                  <span>Вариант {chosen.key} · Выберите свой сюжет или</span>
                  <button type="button" onClick={() => answer({ ...guessed, [variant]: -1 })}>
                    узнайте пьесу
                  </button>
                </>
              ) : (
                'Как вам кажется, кто за дверью в тишине?'
              )}
            </div>
          )}
        </div>
      </div>
      {chosen && revealed && (
        <div className="scene-result" aria-live="polite">
          <div>
            <small>
              {chosen.score.composer} · {levels[chosen.score.level]} уровень
            </small>
            <strong>{chosen.score.title}</strong>
          </div>
          <p>{chosen.detail}</p>
          <div className="scene-actions">
            <button
              type="button"
              onClick={() => actions.open(chosen.score, pageAt(chosen.score, chosen.start))}
            >
              <BookOpen size={18} aria-hidden />
              Открыть ноты
            </button>
            <button
              type="button"
              onClick={() => {
                actions.open(chosen.score)
                p.practice(chosen.score, {
                  start: chosen.start,
                  end: chosen.start + duration,
                  speed: 1,
                  example: true,
                })
              }}
            >
              <Repeat2 size={18} aria-hidden />
              Разучить фрагмент
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
