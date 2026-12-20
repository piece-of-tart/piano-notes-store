import { Heart } from 'lucide-react'
import { levels, type Score } from '../shared'
import type { Actions } from '../app/actions'

export function FavoriteStatus({ actions }: { actions: Actions }) {
  const { error, notice, retry, busy } = actions.favorites
  if (error)
    return (
      <div className="feedback-message error" role="alert">
        <span>{error}</span>
        <button className="link" disabled={busy} onClick={retry}>
          Повторить
        </button>
      </div>
    )
  return notice ? (
    <div className="feedback-message" role="status">
      {notice}
    </div>
  ) : null
}

export function Favorite({ s, actions, compact }: { s: Score; actions: Actions; compact?: boolean }) {
  if (s.state !== 'published' && s.state !== 'unlisted') return null
  const saved = actions.likes.includes(s.id)
  return (
    <button
      type="button"
      className={'favorite icon' + (saved ? ' saved' : '')}
      disabled={actions.favorites.busy}
      aria-pressed={saved}
      aria-label={
        (saved ? 'Убрать из избранного' : 'В избранное') + (compact ? ' в плеере' : ' — ' + s.title)
      }
      onClick={() => actions.like(s)}
    >
      <Heart fill={saved ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Difficulty({ level }: { level: number }) {
  return (
    <span className={'level l' + level}>
      <span className="bars" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {levels[level]}
    </span>
  )
}
