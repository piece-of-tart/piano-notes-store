import { useMemo, useState } from 'react'
import { ArrowRight, BookOpen, Bookmark, Check, ChevronDown, CornerUpLeft, Play, Trash2 } from 'lucide-react'
import type { Actions } from '../app/actions'
import { Difficulty } from '../shared/ScoreControls'
import { clock, Cover, editionCredit, levels, price, type Score } from '../shared'
import { currentKeys, mismatch, spanLabel } from '../instrument/keyboard'
import { pageAt } from '../reader/pageCues'
import { LoopInfo } from '../player/LoopInfo'
import { type Entry, forget, readEntry, updatePlan, useRevision, useStudies } from './entries'
import { demoId, type Collection } from '../collections'
import { cycles } from '../cycles'
import { entries as published, guideData } from '../app/content'
import { bannerImage } from '../shared/editorial'
import { Notes, writeError } from './StudyTools'
import { NextPiece } from './NextPiece'
import './study.css'

type Props = { actions: Actions; go: (path: string) => void }
type Row = { entry: Entry; actions: Actions }
function resume({ entry, actions }: Row, listen: boolean) {
  const { score, page, loop } = entry
  // A manual bookmark wins for a silent return. For an A–B loop, use
  // authored page cues where available, never estimate a page from elapsed time.
  const playing = listen && loop
  actions.p.stop()
  actions.open(score, playing && pageAt(score, loop.start) !== undefined ? undefined : page)
  if (playing) actions.p.practice(score, loop)
}

function WhichVersion({ score }: { score: Score }) {
  const version = score.arrangements?.find((a) => a.id === score.id)
  const credit =
    editionCredit(score).split(' · ')[0] || (version?.original ? 'Основная версия' : 'Аранжировка')
  return (
    <>
      {levels[score.level]}
      {(version || score.excerpt) && ' · ' + credit}
    </>
  )
}

export function StudyShortcut({ actions }: Pick<Props, 'actions'>) {
  const { entries, problem } = useStudies(actions.p.userId ?? 'guest')
  const last = entries.find((item) => !item.played)
  if (!last || problem) return null
  const { score, loop, page } = last
  return (
    <div className="wrap study-shortcut">
      <button
        type="button"
        className="resume-practice"
        onClick={() => resume({ entry: last, actions }, !!loop)}
      >
        <Cover n={score.cover} />
        <span className="resume-title">
          <small>
            Продолжить занятие · <WhichVersion score={score} />
          </small>
          <strong>{score.title}</strong>
        </span>
        <span className="resume-loop">
          {loop ? <LoopInfo loop={loop} /> : page ? 'К закладке · стр. ' + page : 'Открыть ноты'}
        </span>
        <span className="resume-play">
          {loop ? <Play size={16} fill="currentColor" /> : <BookOpen size={18} />}
        </span>
      </button>
    </div>
  )
}

function Lesson({ entry, actions, featured }: Row & { featured?: boolean }) {
  const [warning, setWarning] = useState('')
  const [confirm, setConfirm] = useState(false)
  const account = actions.p.userId ?? 'guest'
  const { score, loop, page, note, played } = entry
  const credit = editionCredit(score)
  function change(remove = false) {
    try {
      if (remove) forget(account, score.id)
      else updatePlan(account, score.id, { played: !played })
      setWarning('')
    } catch {
      setWarning(writeError)
    }
  }
  const read = () => resume({ entry, actions }, false)
  const play = () => resume({ entry, actions }, true)
  return (
    <article
      className={'lesson' + (featured ? ' latest-lesson' : '')}
      aria-label={score.title + ' · ' + levels[score.level]}
    >
      <div className="lesson-art">
        <Cover n={score.cover} />
      </div>
      <div className="lesson-body">
        <div className="lesson-meta">
          {featured && <strong>Последнее занятие</strong>}
          <Difficulty level={score.level} />
          <span>{score.pages} стр.</span>
          <span>{clock(score.durationMs)}</span>
        </div>
        <h3>
          <button type="button" onClick={read}>
            {score.title}
          </button>
        </h3>
        <p className="lesson-by">
          {score.composer}
          {credit && ' · ' + credit}
        </p>
        {note && (
          <p className="personal-note" dir="auto">
            {note}
          </p>
        )}
        <div className="lesson-main">
          {loop && (
            <button type="button" className="primary" onClick={play}>
              <Play size={16} fill="currentColor" />
              Продолжить повтор
            </button>
          )}
          <button className={loop ? 'link' : 'primary'} type="button" onClick={read}>
            {page ? (
              <>
                <Bookmark size={16} /> К закладке · стр. {page}
              </>
            ) : (
              <>
                <BookOpen size={17} /> Открыть ноты
              </>
            )}
          </button>
        </div>
        {loop && <LoopInfo loop={loop} />}
        <div className="lesson-more">
          <Notes account={account} score={score} note={note} />
          <button
            type="button"
            className="link"
            aria-label={played ? 'Разучивать снова' : 'Отметить сыгранным'}
            onClick={() => change()}
          >
            {played ? (
              <>
                <CornerUpLeft size={16} />
                <span>Разучивать снова</span>
              </>
            ) : (
              <>
                <Check size={17} />
                <span>Отметить сыгранным</span>
              </>
            )}
          </button>
          <button
            type="button"
            className="icon"
            aria-expanded={confirm}
            aria-label="Убрать из занятий"
            title="Убрать из занятий"
            onClick={() => setConfirm(!confirm)}
          >
            <Trash2 size={16} />
          </button>
        </div>
        {confirm && (
          <div className="forget-lesson">
            <p>Убрать пьесу из занятий? Вместе с ней удалятся заметка, закладка и повтор в этом браузере.</p>
            <button type="button" className="secondary" onClick={() => change(true)}>
              Убрать пьесу
            </button>
            <button type="button" className="link" onClick={() => setConfirm(false)}>
              Отмена
            </button>
          </div>
        )}
        {warning && <p role="alert">{warning}</p>}
      </div>
    </article>
  )
}

function FirstLesson({ go }: Pick<Props, 'go'>) {
  const first = cycles.find((cycle) => cycle.key === 'first-minuets')
  if (
    !first ||
    first.editions.length !== 3 ||
    !first.editions.every((id) => guideData.duets.some((duet) => demoId(duet.number) === demoId(id)))
  ) {
    return (
      <p className="empty">Сохраните повтор, заметку или закладку в нотах, чтобы вернуться к пьесе здесь.</p>
    )
  }
  return (
    <section className="first-lesson">
      <div className="lesson-art">
        <Cover n={bannerImage(published, 'practice') ?? first.cover} />
      </div>
      <div>
        <h2>Сыграем в дуэте?</h2>
        <p>
          Выберите менуэт и нажмите «Сыграть правой под бас». Рояль покажет четыре такта и оставит вам
          мелодию. Сохраните повтор, заметку или закладку, чтобы вернуться к пьесе здесь.
        </p>
        <button type="button" className="primary" onClick={() => go('/?collection=first-minuets')}>
          Попробовать менуэты <ArrowRight size={17} />
        </button>
        <p className="lesson-hint">Три пьесы начального уровня · 49 клавиш · Бесплатно</p>
      </div>
    </section>
  )
}

// Only report progress when all editions are visible. A filtered page cannot
// establish the user's progress for the complete collection.
export function StudyProgress({
  collection,
  items,
  actions,
}: {
  collection: Collection
  items: Score[]
  actions: Actions
}) {
  const local = useRevision(actions.p.userId ?? 'guest')
  const progress = useMemo(() => {
    if (items.length !== collection.editions.length) return
    const scores = new Map(items.map((s) => [s.id, s]))
    const ordered = collection.editions.map((n) => scores.get(demoId(n)))
    if (!ordered.every((s): s is Score => s?.owned === true)) return
    const remaining = ordered.filter((s) => !readEntry(local.account, s)?.played)
    if (remaining.length === ordered.length) return
    return { next: remaining[0], count: ordered.length - remaining.length }
  }, [collection, items, local])
  if (!progress) return null
  const { count, next } = progress
  return (
    <section className="study-progress" aria-label="Прогресс в сборнике">
      <span>
        <Check size={17} /> Сыграно {count} из {items.length}
      </span>
      <progress max={items.length} value={count} aria-label="Сыграно в сборнике" />
      {next ? (
        <button
          className="link"
          type="button"
          onClick={() => actions.open(next, readEntry(local.account, next)?.page)}
        >
          Дальше · {next.title}
          {next.excerpt && ' · Учебный фрагмент'}
          <ArrowRight size={16} />
        </button>
      ) : (
        <strong>Сборник пройден</strong>
      )}
    </section>
  )
}

// Offer a harder arrangement only after the learner marks this one as played.
// Its card rechecks access, never inheriting an earlier purchase or A–B loop.
function NextLevel({ score, excluded, go }: { score: Score; excluded: string[]; go: Props['go'] }) {
  const next = score.arrangements?.find((a) => a.level > score.level)
  if (!next || excluded.includes(next.id)) return null
  const keys = currentKeys()
  const warning = next.keyboard ? mismatch(next.keyboard, keys) : 'Диапазон этой версии пока неизвестен'
  return (
    <section className="next-level" aria-label="Следующий уровень">
      <div>
        <h2>«{score.title}» на следующем уровне</h2>
        <p>
          {levels[next.level]} · {editionCredit(next) || (next.original ? 'Основная версия' : 'Аранжировка')}{' '}
          · {next.pages} стр. · {clock(next.durationMs)} · {next.price ? price(next.price) : 'Бесплатно'}
        </p>
        <p className={warning ? 'level-alert' : ''}>
          {warning
            ? warning + '. Ваш диапазон ' + spanLabel(keys) + '.'
            : 'Помещается на клавиатуре ' + spanLabel(keys)}
        </p>
      </div>
      <button
        className="secondary"
        type="button"
        onClick={() => go('/practice?score=' + encodeURIComponent(next.id))}
      >
        Посмотреть версию <ArrowRight size={16} />
      </button>
    </section>
  )
}

export function Study({ actions, go }: Props) {
  const { entries, unavailable, loading, problem, retry } = useStudies(actions.p.userId ?? 'guest')
  const excluded = useMemo(() => entries.map((s) => s.score.id), [entries])
  const active = entries.filter((s) => !s.played)
  const played = entries.filter((s) => s.played)
  const source = active[0] ?? played[0]
  return (
    <div className="wrap study-board">
      <div className="study-heading">
        <h1>Мои занятия</h1>
        <button className="link" type="button" onClick={() => go('/?maxPrice=0')}>
          Выбрать ноты <ArrowRight size={17} />
        </button>
      </div>
      <p className="study-intro">
        {actions.p.userId
          ? 'Ваши занятия сохраняются в этом браузере отдельно для каждого аккаунта.'
          : 'Гостевые занятия сохраняются в этом браузере отдельно от аккаунта.'}
      </p>
      {problem ? (
        <div className="empty" role="alert">
          <p>{problem}</p>
          <button type="button" className="secondary" onClick={retry}>
            Повторить
          </button>
        </div>
      ) : loading ? (
        <p className="empty" role="status">
          Загружаем занятия…
        </p>
      ) : (
        <>
          {unavailable > 0 && (
            <p className="muted" role="status">
              Сейчас недоступно изданий — {unavailable}. Записи в браузере сохранены.
            </p>
          )}
          {!source && <FirstLesson go={go} />}
          {!!active.length && (
            <section aria-label="Разучиваю">
              {active.map((entry, i) => (
                <Lesson key={entry.score.id} entry={entry} actions={actions} featured={i === 0} />
              ))}
            </section>
          )}
          {!!played.length && (
            <details className="played-lessons">
              <summary>
                <Check size={18} />
                Сыграно · {played.length}
                <ChevronDown size={18} />
              </summary>
              {played.map((entry) => (
                <Lesson key={entry.score.id} entry={entry} actions={actions} />
              ))}
            </details>
          )}
          {played[0] && <NextLevel score={played[0].score} excluded={excluded} go={go} />}
          {source && <NextPiece source={source.score} excluded={excluded} actions={actions} go={go} />}
        </>
      )}
    </div>
  )
}
