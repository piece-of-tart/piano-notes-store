import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Play, Square } from 'lucide-react'
import { stories, type Story, type Comparison } from './articles'
import { Cover, levels, publicEditions, type Score } from '../shared'
import { collections, demoId } from '../collections'
import { cycles } from '../cycles'
import { PlayButton } from '../Playback'
import type { Actions } from '../app/actions'
import { Favorite } from '../shared/ScoreControls'
import { PlaySelection } from '../Listening'
import { validSegment } from '../player/practice'
import { Scene } from './Scene'
import { BassGuide, PreludeLesson } from './Prelude'
import { Kinderszenen, SceneEditions } from './Kinderszenen'
import { guideData } from '../app/content'
import { filmEditions } from './films'
import { FilmIndex } from './FilmIndex'
import { JournalThemes } from '../instrument/ThemeComparison'
import { Kicker, Link, Print, StoryCard, type Go } from './JournalShelf'
import { connectsStory } from './previews'
import { focusNotes, NotesLink } from './NotesLink'

const storyAt = (path: string) => stories.find((s) => '/journal/' + s.slug === path)

function useStoryMusic(s: Story) {
  const [items, setItems] = useState<Score[]>()
  const [failed, setFailed] = useState(false)
  const [retry, again] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void publicEditions(s.numbers.map(demoId), signal, { sort: 'selection' })
      .then((items) => {
        if (!signal.aborted) setItems(items)
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [s, retry])
  return {
    items,
    failed,
    retry: () => {
      again((n) => n + 1)
      setFailed(false)
    },
  }
}

function Excerpts({ example, items, actions }: { example: Comparison; items?: Score[]; actions: Actions }) {
  const p = actions.p
  const choices = example.clips.flatMap((clip) => {
    const score = items?.find((s) => s.id === demoId(clip.edition ?? example.edition))
    if (!score?.owned || score.price !== 0 || !validSegment(clip, score.durationMs)) return []
    const active = Boolean(
      p.playing &&
      p.current(score) &&
      p.loop?.example &&
      p.loop.start === clip.start &&
      p.loop.end === clip.end,
    )
    return [{ clip, score, active }]
  })
  if (!choices.length || choices.length !== example.clips.length) return null
  const first = choices[0].score
  const paired = choices.some(({ score }) => score.id !== first.id)
  const playing = choices.find((c) => c.active)
  return (
    <aside className="excerpts" aria-label="Сравнить на слух">
      <strong>Сравните на слух</strong>
      <div>{example.question}</div>
      {example.pulse && (
        <BeatGuide
          pulse={example.pulse}
          elapsed={playing && p.status === 'playing' ? p.position - playing.clip.start : undefined}
        />
      )}
      <div className={'excerpt-choices' + (paired ? ' paired' : '')}>
        {choices.map(({ clip, score, active }) => {
          const Icon = active ? Square : Play
          const label = (active ? 'Остановить' : 'Повторять') + ' такты ' + clip.bars
          return (
            <div key={score.id + ':' + clip.start}>
              <button
                type="button"
                className="excerpt-play"
                aria-pressed={active}
                aria-label={paired ? label + ' — ' + clip.title : label}
                onClick={() => {
                  if (active) p.stop()
                  else p.practice(score, { start: clip.start, end: clip.end, speed: 1, example: true })
                }}
              >
                <Icon size={16} fill="currentColor" />
                <span>
                  <small>Такты {clip.bars}</small>
                  {clip.title}
                </span>
              </button>
              {paired && (
                <button
                  type="button"
                  className="link"
                  aria-label={'Открыть ноты — ' + clip.title}
                  onClick={() => actions.open(score)}
                >
                  <BookOpen size={16} /> Открыть ноты
                </button>
              )}
            </div>
          )
        })}
      </div>
      {!paired && (
        <button className="link" onClick={() => actions.open(first)}>
          <BookOpen size={16} /> Открыть ноты среднего уровня
        </button>
      )}
    </aside>
  )
}

// Use the playback clock so the cue follows tempo changes, seeking and loop restarts.
function BeatGuide({ pulse, elapsed }: { pulse: NonNullable<Comparison['pulse']>; elapsed?: number }) {
  const { bpm, beatsPerBar, directions } = pulse
  const count = beatsPerBar * directions.length
  const beat = elapsed === undefined ? -1 : Math.floor((elapsed * bpm) / 60000) % count
  return (
    <div className="excerpt-beats" aria-hidden="true">
      {directions.map((label, bar) => (
        <div key={label}>
          <small>{label}</small>
          {Array.from({ length: beatsPerBar }, (_, i) => {
            const index = bar * beatsPerBar + i
            return (
              <span key={index} data-current={beat === index}>
                {index + 1}
              </span>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function StoryMusic({
  story: s,
  actions,
  music,
}: {
  story: Story
  actions: Actions
  music: ReturnType<typeof useStoryMusic>
}) {
  const { items, failed, retry } = music
  return (
    <section className="story-music" aria-label="Ноты к статье">
      <div>
        <h2>Сыграть за роялем</h2>
        {items && <PlaySelection actions={actions} items={items} title={s.title} />}
      </div>
      <p>{s.listening}</p>
      {failed ? (
        <button className="link" onClick={retry}>
          Загрузить ноты ещё раз
        </button>
      ) : !items ? (
        <span role="status">Загружаем ноты…</span>
      ) : items.length === 0 ? (
        <span>Эти издания сейчас недоступны.</span>
      ) : (
        <ul>
          {items.map((score) => (
            <li key={score.id}>
              <PlayButton p={actions.p} s={score} />
              <button className="read-piece" onClick={() => actions.open(score)}>
                <Cover n={score.cover} />
                <span>
                  <b>{score.title}</b>
                  <small>
                    {score.composer} · {levels[score.level]}
                    {score.excerpt ? ' · Фрагмент' : ''}
                  </small>
                </span>
                <BookOpen size={19} />
              </button>
              <Favorite actions={actions} s={score} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function Journal({ path, go, actions }: { path: string; go: Go; actions: Actions }) {
  const story = storyAt(path)
  const [category, choose] = useState('Все статьи')
  useEffect(() => {
    if (path !== '/journal' || location.hash !== '#films') return
    const films = document.getElementById('films')
    films?.scrollIntoView()
    films?.focus({ preventScroll: true })
  }, [path])
  if (path === '/journal') {
    const [first, ...rest] = stories.filter((s) => category === 'Все статьи' || s.category === category)
    return (
      <div className="wrap journal-index">
        <div className="story-header">
          <h1>Журнал</h1>
          <div role="group" aria-label="Рубрики">
            {['Все статьи', ...new Set(stories.map((s) => s.category))].map((topic) => (
              <button
                type="button"
                key={topic}
                aria-pressed={category === topic}
                onClick={() => choose(topic)}
              >
                {topic}
              </button>
            ))}
          </div>
        </div>
        {!first && <p className="empty">В журнале пока нет статей.</p>}
        {first && <StoryCard story={first} lead go={go} />}
        {filmEditions.size > 0 && (category === 'Все статьи' || category === 'Кино') && (
          <FilmIndex actions={actions} />
        )}
        <div className="story-grid">
          {rest.map((s) => (
            <StoryCard key={s.slug} story={s} go={go} />
          ))}
        </div>
      </div>
    )
  }
  if (!story)
    return (
      <div className="empty">
        <h1>Статья не найдена</h1>
        <Link path="/journal" go={go} className="link">
          Вернуться в журнал
        </Link>
      </div>
    )
  return <Article key={story.slug} story={story} go={go} actions={actions} />
}

function Article({ story, go, actions }: { story: Story; go: Go; actions: Actions }) {
  const music = useStoryMusic(story)
  const article = useRef<HTMLElement>(null)
  const source: string | undefined = history.state?.storyFrom
  const fromScore = source && connectsStory('/journal/' + story.slug, source)
  const origin =
    fromScore && music.items?.find((s) => s.id === source && s.owned && !s.price && s.state === 'published')
  useEffect(() => {
    if (new URLSearchParams(location.search).has('score')) return
    if (location.hash === '#notes') focusNotes()
    else if (fromScore) article.current?.focus({ preventScroll: true })
  }, [fromScore])
  const childhood =
    story.slug === 'schumann' && guideData.schumann.length > 0 && guideData.themeCues.length > 0
  const [revealed, reveal] = useState(
    () => !childhood || new URLSearchParams(location.search).has('score') || location.hash === '#notes',
  )
  const next = stories[(stories.indexOf(story) + 1) % stories.length]!
  return (
    <article className="wrap journal-story" ref={article} tabIndex={-1}>
      <div className="story-trail">
        {origin && (
          <button
            type="button"
            className="story-edition story-return"
            onClick={() => {
              actions.p.stop()
              history.back()
            }}
          >
            <BookOpen size={17} aria-hidden />
            Вернуться к нотам · {levels[origin.level]}
          </button>
        )}
        <Link className="link back-stories" path="/journal" go={go}>
          <ArrowLeft size={17} /> Все статьи
        </Link>
        {story.category === 'Кино' && (
          <Link className="link back-stories" path="/journal#films" go={go}>
            Музыка из кино <ArrowRight size={17} />
          </Link>
        )}
      </div>
      {childhood ? (
        <Kinderszenen
          story={story}
          actions={actions}
          {...music}
          revealed={revealed}
          reveal={() => reveal(true)}
        />
      ) : story.slug === 'door' && guideData.scene.length ? (
        <Scene story={story} actions={actions} {...music} />
      ) : (
        <div className="story-intro">
          <div>
            <Kicker story={story} />
            <h1>{story.title}</h1>
            <p>{story.lead}</p>
            <NotesLink>
              <BookOpen size={18} /> К нотам и записям
            </NotesLink>
          </div>
          <Print story={story} />
        </div>
      )}
      {(story.slug === 'ragtime' || story.slug === 'chopin') && music.items && (
        <JournalThemes
          items={music.items}
          p={actions.p}
          open={actions.open}
          guide={
            story.slug === 'chopin' && music.items ? (
              <>
                <p>Выберите версию и следите за басом в тактах 1–4. В обоих примерах мы пропустили затакт.</p>
                <BassGuide items={music.items} p={actions.p} />
              </>
            ) : undefined
          }
        />
      )}
      {revealed && (
        <div className="story-prose">
          {story.sections.map((section) => {
            const number = section.edition
            const score = !childhood && number && music.items?.find((item) => item.id === demoId(number))
            return (
              <section key={section.heading} aria-label={section.listen ? section.heading : undefined}>
                <h2>{section.heading}</h2>
                {section.text.map((text) => (
                  <p key={text}>{text}</p>
                ))}
                {childhood && typeof number === 'number' && music.items && (
                  <SceneEditions actions={actions} number={number} items={music.items} />
                )}
                {section.comparison && (
                  <Excerpts example={section.comparison} items={music.items} actions={actions} />
                )}
                {(score || section.source) && (
                  <div className="story-references">
                    {section.listen && score && score.owned && !score.price && (
                      <PlayButton s={score} p={actions.p} />
                    )}
                    {score && (
                      <Link
                        className="story-edition"
                        path={'/journal/' + story.slug + '?score=' + score.id}
                        go={() => actions.open(score)}
                      >
                        <BookOpen size={17} aria-hidden />
                        Открыть ноты · {levels[score.level]} уровень
                      </Link>
                    )}
                    {section.source && (
                      <a href={section.source.url} className="story-source" target="_blank" rel="noreferrer">
                        {section.source.name}
                        <ArrowUpRight size={15} />
                      </a>
                    )}
                  </div>
                )}
              </section>
            )
          })}
          {story.collection &&
            [...collections, ...cycles].some((item) => item.key === story.collection?.key) && (
              <Link className="story-edition" path={'/?collection=' + story.collection.key} go={go}>
                {story.collection.label} <ArrowRight size={17} />
              </Link>
            )}
          {story.slug === 'chopin' && music.items && <PreludeLesson items={music.items} go={go} />}
          <div id="notes" tabIndex={-1}>
            <StoryMusic story={story} actions={actions} music={music} />
          </div>
          {next !== story && (
            <Link go={go} path={'/journal/' + next.slug} className="story-next">
              <Print story={next} />
              <span>
                <small>Читать дальше</small>
                <b>{next.title}</b>
              </span>
              <ArrowRight size={20} />
            </Link>
          )}
        </div>
      )}
    </article>
  )
}
