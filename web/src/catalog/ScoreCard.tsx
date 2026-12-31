import { BookOpen, ChevronDown, FileMusic } from 'lucide-react'
import { Cover, clock, price, type Score } from '../shared'
import { PlayButton } from '../Playback'
import { GallerySample } from '../GallerySample'
import { Credit } from '../composers/Composers'
import type { Profile } from '../composers/profiles'
import { Favorite, Difficulty } from '../shared/ScoreControls'
import type { Actions } from '../app/actions'

function CardTime({ label, ms, compact }: { label: string; ms: number; compact?: boolean }) {
  const seconds = Math.floor(ms / 1000)
  const spoken = (seconds >= 60 ? Math.floor(seconds / 60) + ' мин ' : '') + (seconds % 60) + ' с'
  return (
    <time className="score-time" dateTime={'PT' + seconds + 'S'}>
      <span className="spoken-time">{label + ' — ' + spoken}</span>
      <span aria-hidden="true">
        {!compact && label + ' '}
        {clock(ms)}
      </span>
    </time>
  )
}

export function ScoreCard({
  compare,
  s,
  actions,
  grid,
  go,
  profile,
}: {
  s: Score
  actions: Actions
  grid: boolean
  compare: (score: Score) => void
  go: (path: string) => void
  profile?: Profile
}) {
  const variants = s.state === 'published' && s.arrangements && s.arrangements.length > 1 && (
    <button
      type="button"
      className="variants-badge"
      aria-haspopup="dialog"
      aria-label={'Сравнить уровни — ' + s.title}
      onClick={() => compare(s)}
    >
      {s.arrangements.length} уровня <ChevronDown size={14} aria-hidden />
    </button>
  )
  const excerpt = s.excerpt
  const current = actions.p.current(s)
  const preview = !s.owned && <CardTime label="Превью" ms={s.previewMs} />
  const recording = (
    <CardTime
      label={excerpt ? 'Фрагмент' : s.owned ? 'Запись' : 'Целиком'}
      ms={s.durationMs}
      compact={s.owned && !excerpt}
    />
  )
  return (
    <article className="score" data-free={s.price === 0} data-playing={current && actions.p.playing}>
      <div className="cover">
        {current && s.state === 'published' && !s.owned && s.price > 0 ? (
          <GallerySample score={s} playing={actions.p.status === 'playing'} />
        ) : (
          <Cover n={s.cover} />
        )}
        {grid && variants}
        <Favorite s={s} actions={actions} />
        <PlayButton s={s} p={actions.p} />
        {grid && <span className="duration">{preview || recording}</span>}
      </div>
      <div className="info">
        <h3>
          <button className="title" onClick={() => actions.open(s)} title={s.title}>
            {s.title}
          </button>
        </h3>
        <span className="composer">
          {excerpt && !s.owned && <strong>Учебный фрагмент · </strong>}
          <Credit score={s} go={go} current={profile} />
        </span>
        <div className="properties">
          <Difficulty level={s.level} />
          {!grid && variants}
          <span className="pages">
            <FileMusic size={15} />
            {s.pages} стр.
          </span>
          {!grid && (
            <span className="score-times">
              {preview}
              {recording}
            </span>
          )}
        </div>
        <div className="cardprice">
          {s.owned ? (
            <span className="owned">
              <BookOpen size={16} /> {s.price === 0 ? 'Бесплатно' : 'Доступно'}
            </span>
          ) : (
            <>
              {price(s.price)}
              {grid && recording}
            </>
          )}
        </div>
      </div>
    </article>
  )
}
