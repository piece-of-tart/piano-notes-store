import { lazy, Suspense } from 'react'
import { Pause, Play } from 'lucide-react'
import type { Technique } from './player/Technique'
import { demoId } from './collections'
import cues from './lessonCues.json'
import classics from '../../internal/media/classical/catalog.json'
import miniatures from './miniatures.json'
import czerny from './czerny.json' with { type: 'json' }
import preludes from './prelude.json'
import schumann from './schumann.json'
import themes from './instrument/themeCues.json'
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

// These notes describe specific editions in internal/media.
// Other arrangements, including later versions of the same work, can differ.
type Guide = {
  title: string
  beats: 2 | 3 | 4
  bpm: number
  tip: string
  lesson?: { focus: [string, string]; middle: string }
}

// Cuts in the performed track, verified against PerformDemo in internal/media/lesson_test.go.
const lessonCues = new Map(cues.map((cue) => [demoId(cue.number), cue]))

const guides = new Map<string, Guide>([
  [
    demoId(1),
    {
      title: 'Лунная дорожка',
      beats: 4,
      bpm: 76,
      tip: 'Выделите мелодию правой руки. В левой играйте переборы ровно, без акцента на верхней ноте.',
      lesson: {
        focus: ['Ровный перебор', 'Длинные ноты над басом'],
        middle: 'В такте 20 тяните обе длинные ноты мелодии. Пусть перебор под ними остаётся ровным.',
      },
    },
  ],
  [
    demoId(2),
    {
      title: 'Сады Киото',
      beats: 4,
      bpm: 80,
      tip: 'Сыграйте левой рукой две длинные ноты на такт. Напойте первую фразу, затем сыграйте её правой рукой.',
      lesson: {
        focus: ['Бас и мелодия', 'Смена баса на «три»'],
        middle:
          'В такте 19 смените бас и мелодию вместе на «три». Сохраните тот же шаг баса в следующем такте.',
      },
    },
  ],
  [
    demoId(3),
    {
      title: 'Северное сияние',
      beats: 4,
      bpm: 98,
      tip: 'В арпеджио левой руки дойдите до верхней ноты и сразу начните спуск. Сохраните ровный пульс восьмых.',
      lesson: {
        focus: ['Подъём и спуск арпеджио', 'Четверть над восьмыми'],
        middle: 'В конце тактов 17–19 задержите правую руку на четверти. Левая продолжает движение восьмыми.',
      },
    },
  ],
  [
    demoId(4),
    {
      title: 'Осенний вальс',
      beats: 3,
      bpm: 92,
      tip: 'На «раз» выделите бас. На «два» и «три» сыграйте двузвучия легче и тише, чтобы мелодия звучала яснее.',
      lesson: {
        focus: ['Лёгкий шаг вальса', 'Фраза из четырёх тактов'],
        middle: 'В каждом такте мелодия делает три ровных шага. Свяжите все четыре такта в одну фразу.',
      },
    },
  ],
  [
    demoId(5),
    {
      title: 'Море в тумане',
      beats: 4,
      bpm: 64,
      tip: 'Отстучите четыре ровные доли. Левой рукой на вторую долю сыграйте две восьмые и вернитесь к четвертям.',
      lesson: {
        focus: ['Две восьмые в басу', 'Мелодия четвертями'],
        middle: 'В такте 19 играйте правой рукой ровные четверти, пока левая делит вторую долю пополам.',
      },
    },
  ],
  [
    demoId(6),
    {
      title: 'Снег за окном',
      beats: 4,
      bpm: 72,
      tip: 'Тяните первую ноту мелодии на «раз-и-два». На следующее «и» сыграйте короткую ноту и свяжите её с третьей.',
      lesson: {
        focus: ['Ритм с точкой', 'Короткая нота до баса'],
        middle: 'В каждом такте короткая нота звучит перед сменой баса. Сыграйте все четыре такта без пауз.',
      },
    },
  ],
  [
    demoId(7),
    {
      title: 'Вечерний Париж',
      beats: 3,
      bpm: 106,
      tip: 'В первом такте сыграйте правой рукой четыре восьмые и четверть. Добавьте бас и два лёгких созвучия.',
      lesson: {
        focus: ['Четыре восьмые подряд', 'Одна нота на две доли'],
        middle: 'В такте 20 правая рука держит ноту две доли. Сыграйте под ней бас и первое созвучие.',
      },
    },
  ],
  [
    demoId(8),
    {
      title: 'Рассвет в горах',
      beats: 4,
      bpm: 92,
      tip: 'В левой руке чередуйте одиночные ноты и двузвучия. Держите ровный шаг марша, пока мелодия идёт вверх.',
      lesson: {
        focus: ['Ровный шаг марша', 'Восьмые на «два»'],
        middle: 'В такте 19 сыграйте две восьмые на второй доле. Удержите прежний шаг в басу.',
      },
    },
  ],
  [
    demoId(9),
    {
      title: 'Этюд до мажор',
      beats: 4,
      bpm: 118,
      tip: 'Сгруппируйте первые восемь нот мелодии по две. Начинайте каждую пару одновременно с левой рукой.',
      lesson: {
        focus: ['Восьмые по две', 'Акцент на «раз»'],
        middle:
          'В начале такта выделите первую пару восьмых вместе с двузвучием в басу. Остальные сыграйте легче.',
      },
    },
  ],
  [
    demoId(10),
    {
      title: 'Тихая гавань',
      beats: 4,
      bpm: 68,
      tip: 'В первом такте ведите мелодию к средней ноте и мягко вернитесь к первой. Бас меняйте на третью долю.',
      lesson: {
        focus: ['Возврат к первой ноте', 'Две ноты на один бас'],
        middle:
          'В такте 17 сыграйте по две ноты мелодии на один бас. В такте 20 меняйте бас вместе с мелодией.',
      },
    },
  ],
  [
    demoId(11),
    {
      title: 'Весенний дождь',
      beats: 4,
      bpm: 108,
      tip: 'Сохраняйте ровные восьмые в левой руке, когда правая задерживается на четверти в середине первого такта.',
      lesson: {
        focus: ['Пульс левой руки', 'Группировка по две доли'],
        middle:
          'В тактах 17–19 считайте по две доли. На каждой второй доле держите мелодию над двумя нотами баса.',
      },
    },
  ],
  [
    demoId(12),
    {
      title: 'Колыбельная',
      beats: 3,
      bpm: 62,
      tip: 'Во втором такте удержите первую ноту мелодии на два счёта. Левой рукой сыграйте три мягкие четверти.',
      lesson: {
        focus: ['Мелодия на два счёта', 'Три шага под одной нотой'],
        middle: 'В такте 20 оставьте правую руку на одной ноте. Проведите под ней все три тихих шага баса.',
      },
    },
  ],
  [
    demoId(101),
    {
      title: 'К Элизе, WoO 59',
      beats: 3,
      bpm: 92,
      tip: 'Начните правой рукой. Затем оставьте в плеере только левую и попробуйте вместе с басом вернуться к началу темы.',
    },
  ],
  [
    demoId(102),
    {
      title: 'В пещере горного короля',
      beats: 4,
      bpm: 86,
      tip: 'Слушайте левую руку. Ровно отсчитайте четыре доли и тихо сыграйте мелодию правой рукой поверх баса.',
    },
  ],
  [
    demoId(103),
    {
      title: 'В пещере горного короля',
      beats: 4,
      bpm: 96,
      tip: 'Сначала сыграйте марш под партию левой руки. Поставьте на повтор переход к ускорению и проверьте, где начинает сбиваться шаг.',
    },
  ],
  [
    demoId(104),
    {
      title: 'Артист эстрады (The Entertainer)',
      beats: 4,
      bpm: 100,
      tip: 'Напойте первую тему под бас. Перед тем как сыграть её, прохлопайте короткие затакты, продолжая считать четыре доли.',
    },
  ],
  [
    demoId(105),
    {
      title: 'Артист эстрады (The Entertainer)',
      beats: 2,
      bpm: 64,
      tip: 'После вступления чередуйте бас и аккорд левой рукой. Включите в плеере только правую и удерживайте ровный шаг на синкопах.',
    },
  ],
  [
    demoId(106),
    {
      title: 'Менуэт соль мажор, BWV Anh. 114',
      beats: 3,
      bpm: 140,
      tip: 'На половинной скорости послушайте левую руку. В первом такте на третью долю снова звучит соль. Сыграйте мелодию поверх баса, сохраняя ровный шаг.',
    },
  ],
  [
    demoId(107),
    {
      title: 'Менуэт соль минор, BWV Anh. 115',
      beats: 3,
      bpm: 140,
      tip: 'Зациклите первые четыре такта. В третьем такте восьмые играет правая рука, в четвёртом их подхватывает левая. Послушайте партии по очереди и соедините их.',
    },
  ],
  [
    demoId(108),
    {
      title: 'Менуэт фа мажор, KV 2',
      beats: 3,
      bpm: 60,
      tip: 'Включите правую руку и подыграйте ей левой. В первых трёх тактах подержите бас два счёта и меняйте его точно на «три».',
    },
  ],
])

// Fixed-tempo miniatures use the printed bars. Round each absolute
// boundary once, exactly as the MIDI reader does.
const workshops = new Map(
  miniatures.map(({ number, beats, bpm, steps, durationMs }) => {
    const edition = classics.find((entry) => entry.number === number)!
    const micros = Math.round(60_000_000 / bpm)
    const time = (bars: number) => Math.round((bars * beats * micros) / 1000)
    return [
      demoId(number),
      {
        title: edition.title,
        composer: edition.composer,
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
    const { title, composer } = classics.find((e) => e.number === number)!
    return [demoId(number), { ...study, title, composer, tip: study.steps[0].tip }]
  }),
)

// The two Chopin scores have a pickup, different meters and changes of tempo.
// Their absolute positions are checked against both recordings.
const prelude = classics.find((e) => e.number === 16)!
const preludeGuides = new Map(
  preludes.map(({ number, bpm, meter, durationMs, starts, climax, openingTip, climaxTip }) => [
    demoId(number),
    {
      title: prelude.title,
      composer: prelude.composer,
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
    const piece = classics.find((e) => e.number === family)!
    const opening = themes.find((e) => e.number === number)!
    return [
      demoId(number),
      {
        title: piece.title,
        composer: piece.composer,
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
