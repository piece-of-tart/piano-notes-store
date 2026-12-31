import { useState, useRef } from 'react'
import { ArrowDown, LoaderCircle, Play, Square } from 'lucide-react'
import type { Actions } from '../app/actions'
import { demoId } from '../collections'
import { clock, type Score } from '../shared'
import { guideData } from '../app/content'
import { JournalThemes } from '../instrument/ThemeComparison'
import { Kicker, Print } from './JournalShelf'
import { NotesLink } from './NotesLink'
import type { Story } from './articles'
import './kinderszenen.css'

const { schumann: guides, themeCues: themes } = guideData
const scenes = [
  { key: 'А', family: 34, title: 'О чужих странах и людях' },
  { key: 'Б', family: 19, title: 'Грёзы' },
]

function available(items: Score[], family: number) {
  return items.filter(
    (s) =>
      s.owned &&
      !s.price &&
      s.state === 'published' &&
      guides.some((g) => g.family === family && s.id === demoId(g.number) && s.durationMs === g.durationMs),
  )
}

type Props = {
  story: Story
  actions: Actions
  items?: Score[]
  failed: boolean
  retry: () => void
  revealed: boolean
  reveal: () => void
}

export function Kinderszenen({ story, actions, items, failed, retry, revealed, reveal }: Props) {
  const { p } = actions
  const answers = useRef<HTMLElement>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  return (
    <div className="story-intro childhood">
      <div>
        <Kicker story={story} />
        <h1>{story.title}</h1>
        <p>
          {revealed
            ? 'Вот как Шуман назвал эти миниатюры. Ниже можно сравнить начало каждой пьесы в двух версиях и сыграть её целиком.'
            : story.lead}
        </p>
        <section ref={answers} tabIndex={-1} aria-label="Две сцены" className="childhood-listen">
          {scenes.map(({ key, family, title }) => {
            const cue = themes.find((c) => c.number === family)!
            const score = available(items ?? [], family).find((s) => s.id === demoId(family))
            const current = score && p.currentClip(score)
            const playing = !!current && p.playing
            const loading = playing && p.status === 'loading'
            const Icon = loading ? LoaderCircle : playing ? Square : Play
            return (
              <div key={key} className="childhood-row">
                {revealed ? (
                  <span className="childhood-letter">{key}</span>
                ) : (
                  <button
                    type="button"
                    disabled={!score}
                    aria-label={(playing ? 'Остановить' : 'Слушать') + ' сцену ' + key}
                    aria-pressed={playing}
                    onClick={() => {
                      if (playing) p.stop()
                      else if (score) p.clip(score, cue.start, cue.end)
                    }}
                  >
                    <Icon
                      size={15}
                      aria-hidden
                      className={loading ? 'spin' : undefined}
                      fill={loading ? 'none' : 'currentColor'}
                    />
                    {key}
                    <small>
                      {clock(
                        Math.ceil((playing ? Math.max(0, cue.end - p.position) : cue.end) / 1000) * 1000,
                      )}
                    </small>
                  </button>
                )}
                {revealed ? (
                  <div>
                    {names[key]?.trim() && <small>Ваше название · {names[key].trim()}</small>}
                    <strong>{title}</strong>
                  </div>
                ) : items && !score ? (
                  <small>Запись недоступна</small>
                ) : (
                  <input
                    type="text"
                    autoComplete="off"
                    maxLength={70}
                    aria-label={'Ваше название сцены ' + key}
                    placeholder="Ваше название"
                    value={names[key] ?? ''}
                    onChange={(event) => setNames({ ...names, [key]: event.target.value })}
                  />
                )}
              </div>
            )
          })}
          {!revealed && p.clipRange && p.error && <small role="alert">{p.error}</small>}
          {!revealed && failed && (
            <button className="link" onClick={retry}>
              Загрузить записи ещё раз
            </button>
          )}
        </section>
        {revealed ? (
          <NotesLink>
            <ArrowDown size={17} />К нотам и записям
          </NotesLink>
        ) : (
          <>
            <button
              type="button"
              className="primary"
              onClick={() => {
                if (p.clipRange) p.stop()
                reveal()
                answers.current?.focus({ preventScroll: true })
              }}
            >
              Открыть названия и ноты <ArrowDown size={17} aria-hidden />
            </button>
            <small className="childhood-note">Можно оставить поля пустыми. Ответы видны только вам.</small>
          </>
        )}
      </div>
      <Print story={story} />
    </div>
  )
}

export function SceneEditions({
  number,
  items,
  actions,
}: {
  number: number
  items: Score[]
  actions: Actions
}) {
  const scene = scenes.find((s) => s.family === number)
  if (!scene) return null
  return (
    <JournalThemes
      items={available(items, scene.family)}
      p={actions.p}
      open={actions.open}
      guide={
        <p>
          {scene.family === 34
            ? 'Попробуйте услышать тройки между шагами баса.'
            : 'Сосчитайте, сколько голосов добавляется к первой долгой ноте.'}
        </p>
      }
    />
  )
}
