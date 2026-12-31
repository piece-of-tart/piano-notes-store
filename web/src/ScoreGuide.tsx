import { lazy, Suspense } from 'react'
import { Pause, Play } from 'lucide-react'
import type { Technique } from './player/Technique'
import { demoId } from './collections'
import { classics, guideData } from './app/content'
import type { Guide } from './app/guides'
import type { Playback } from './Playback'
import type { Score } from './shared'
import './scoreGuide.css'

const TechniqueButton = lazy(() =>
  import('./player/Technique').catch(() => ({
    default: () => (
      <small role="status">
        Не удалось загрузить пробное упражнение. Обновите страницу, чтобы попробовать ещё раз.
      </small>
    ),
  })),
)

const { lessonCues: cues, miniatures, czerny, prelude: preludes, schumann, themeCues: themes } = guideData
const lessonCues = new Map(cues.map((cue) => [demoId(cue.number), cue]))
const guides = new Map<string, Guide>(guideData.guides.map(({ number, ...guide }) => [demoId(number), guide]))

// Fixed-tempo miniatures use the printed bars. Round each absolute
// boundary once, exactly as the MIDI reader does.
const workshops = new Map(
  miniatures.map(({ number, beats, bpm, steps, durationMs }) => {
    const edition = classics.find((entry) => entry.number === number)
    const micros = Math.round(60_000_000 / bpm)
    const time = (bars: number) => Math.round((bars * beats * micros) / 1000)
    return [
      demoId(number),
      {
        title: edition?.title,
        composer: edition?.composer,
        beats,
        bpm,
        durationMs,
        tip: steps[0].tip,
        steps: steps.map(({ from, to, tip }) => ({
          bars: from + '–' + to,
          start: time(from - 1),
          end: time(to),
          tip,
        })),
      },
    ]
  }),
)

// In Op. 821 the short bars and grace notes require individual cuts.
const studies = new Map(
  czerny.map(({ number, ...study }) => {
    const entry = classics.find((e) => e.number === number)
    return [
      demoId(number),
      { ...study, title: entry?.title, composer: entry?.composer, tip: study.steps[0].tip },
    ]
  }),
)

// The two Chopin scores have a pickup, different meters and changes of tempo.
// Their absolute positions are checked against both recordings.
const prelude = classics.find((e) => e.number === 16)
const preludeGuides = new Map(
  preludes.map(({ number, bpm, meter, durationMs, starts, climax, openingTip, climaxTip }) => [
    demoId(number),
    {
      title: prelude?.title,
      composer: prelude?.composer,
      meter,
      bpm,
      durationMs,
      tip: openingTip,
      steps: [
        { bars: '1–4', start: starts[0], end: starts[4], tip: openingTip },
        { bars: '16–18', start: climax[0], end: climax[1], tip: climaxTip },
      ],
    },
  ]),
)

// In Kinderszenen the opening is the exact phrase heard in the article
// and the edition switcher. No second clock for the same passage.
const scenes = new Map(
  schumann.map(({ number, family, meter, bpm, durationMs, start, end, openingTip, secondTip }) => {
    const piece = classics.find((e) => e.number === family)
    const opening = themes.find((e) => e.number === number)!
    return [
      demoId(number),
      {
        title: piece?.title,
        composer: piece?.composer,
        meter,
        bpm,
        durationMs,
        tip: openingTip,
        steps: [
          { bars: '1–4', start: opening.start, end: opening.end, tip: openingTip },
          { bars: family === 19 ? '21–24' : '9–14', start, end, tip: secondTip },
        ],
      },
    ]
  }),
)

type GuideProps = { s: Pick<Score, 'id' | 'title'>; p?: undefined } | { s: Score; p: Playback }

export function ScoreGuide({
  s,
  p,
  tryTechnique,
}: GuideProps & { tryTechnique?: (trial: Technique) => void }) {
  const workshop = workshops.get(s.id) ?? studies.get(s.id) ?? preludeGuides.get(s.id) ?? scenes.get(s.id)
  const guide = guides.get(s.id) ?? workshop
  if (!guide || guide.title !== s.title) return null
  const cue = lessonCues.get(s.id)
  const lesson = guides.get(s.id)?.lesson
  return (
    <section className="score-guide" aria-label="Что разучим">
      <div className="score-guide-head">
        <h3>Что разучим</h3>
        <span className="score-guide-meter" title="Музыкальный размер">
          {'meter' in guide ? guide.meter : guide.beats + '/4'}
        </span>
        <span title="Начальный темп в четвертях в минуту">{guide.bpm} уд/мин</span>
      </div>
      {s.id === demoId(16) && (
        <p>
          В плеере левая партия соответствует нижнему нотному стану. В финальных аккордах тактов 24–25 часть
          его звуков можно передать правой руке.
        </p>
      )}
      {p &&
      workshop &&
      s.owned &&
      s.price === 0 &&
      s.composer === workshop.composer &&
      s.durationMs === workshop.durationMs ? (
        <div className="guide-steps" role="group" aria-label="Разбор пьесы">
          {workshop.steps.map((step) => (
            <LessonStep key={step.start} s={s} p={p} {...step} />
          ))}
        </div>
      ) : p && cue && lesson && s.price > 0 && s.durationMs === cue.durationMs ? (
        <div className="guide-steps" role="group" aria-label="Разбор пьесы">
          {s.owned && p.userId ? (
            <>
              <LessonStep s={s} p={p} bars="1–4" tip={guide.tip} start={0} end={cue.firstEnd} />
              <LessonStep
                s={s}
                p={p}
                bars="17–20"
                tip={lesson.middle}
                start={cue.middleStart}
                end={cue.middleEnd}
              />
            </>
          ) : (
            <>
              <p>
                <strong>Такты 1–4</strong> {lesson.focus[0]}
              </p>
              <p>
                <strong>Такты 17–20</strong> {lesson.focus[1]}
              </p>
              <small>После покупки — повторы с подсказками.</small>
              {tryTechnique && (
                <Suspense fallback={null}>
                  <TechniqueButton score={s} open={tryTechnique} />
                </Suspense>
              )}
            </>
          )}
        </div>
      ) : (
        <p>{guide.tip}</p>
      )}
    </section>
  )
}

type Step = { s: Score; p: Playback; bars: string; tip: string; start: number; end: number }

function LessonStep({ s, p, bars, tip, start, end }: Step) {
  const text = (
    <span>
      <strong>Такты {bars}</strong> {tip}
    </span>
  )
  const loop = p.current(s) && p.loop?.example === true ? p.loop : undefined
  const active = loop?.start === start && loop.end === end
  const playing = active && p.playing
  const action = playing ? 'Приостановить' : active ? 'Продолжить' : 'Включить'
  return (
    <button
      type="button"
      className="guide-step"
      data-active={active}
      aria-label={action + ' повтор — такты ' + bars + '. ' + tip}
      onClick={() =>
        active ? p.toggle(s) : p.practice(s, { start, end, speed: loop ? p.speed : 0.75, example: true })
      }
    >
      {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
      {text}
    </button>
  )
}
