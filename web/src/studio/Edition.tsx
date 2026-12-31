import { useState } from 'react'
import { BookOpen, ChevronDown, History, LoaderCircle, Pencil, Plus, Send } from 'lucide-react'
import { post, price, Cover, levels, type Score } from '../shared'
import type { OpenEdition } from '../corrections/CorrectionQueue'
import { keyName } from '../tonality/keys'
import { canEdit, states } from './edition'

const actions = {
  submit: 'Отправить на проверку',
  approve: 'Одобрить',
  reject: 'Отклонить',
  unlist: 'Снять с продажи',
}
type Action = keyof typeof actions

type RowProps = {
  score: Score
  moderator: boolean
  openScore: OpenEdition
  edit: (source: Score, arrange?: boolean) => void
  updated: (score: Score) => void
}

export function Edition({ score: s, moderator, openScore, edit, updated }: RowProps) {
  const [decision, setDecision] = useState<Action | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function send(action: Action, reason = '') {
    setError('')
    setBusy(true)
    try {
      const result = await post<Score>('/scores/' + s.id + '/' + action, { reason })
      setDecision(null)
      updated(result)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="studio-row">
      <div className="studio-item">
        <div className="studio-thumbnail">
          <Cover n={s.cover} />
        </div>
        <div className="studio-info">
          <h2>{s.title}</h2>
          <p>
            {s.composer}
            {s.arranger && ' · Аранж. ' + s.arranger}
          </p>
          <p className="muted">
            {levels[s.level]}
            {s.tonality && ' · ' + keyName(s.tonality)}
            {s.pages > 0 && ' · ' + s.pages + ' стр.'} · {s.price === 0 ? 'Бесплатно' : price(s.price)}
          </p>
          {s.excerpt && <span className="studio-excerpt-tag">Учебный фрагмент</span>}
        </div>
        <div className={'studio-state studio-' + s.state}>
          {s.state === 'processing' && <LoaderCircle size={16} aria-hidden />}
          {s.state === 'published' && s.price === 0 ? 'Опубликовано' : states[s.state]}
        </div>
        <div className="studio-actions">
          {s.pages > 0 && (
            <button className="secondary" onClick={() => openScore(s)}>
              <BookOpen size={16} /> Просмотр
            </button>
          )}
          {!moderator && (
            <>
              {canEdit(s) && (
                <button className="secondary" disabled={busy} onClick={() => edit(s)}>
                  <Pencil size={15} /> Редактировать
                </button>
              )}
              {s.state === 'ready' && (
                <button className="primary" disabled={busy} onClick={() => send('submit')}>
                  <Send size={15} /> {actions.submit}
                </button>
              )}
              {s.state === 'published' && (s.arrangements?.length ?? 1) < 3 && (
                <button className="secondary" onClick={() => edit(s, true)}>
                  <Plus size={16} /> Аранжировка
                </button>
              )}
              {(s.state === 'published' || s.state === 'unlisted') && (
                <button className="secondary" onClick={() => edit(s)}>
                  <Plus size={16} /> Новая версия
                </button>
              )}
            </>
          )}
          {moderator && !decision && (
            <>
              {s.state === 'in_review' && (
                <>
                  <button className="secondary" onClick={() => setDecision('reject')}>
                    {actions.reject}
                  </button>
                  <button className="primary" onClick={() => setDecision('approve')}>
                    {actions.approve}
                  </button>
                </>
              )}
              {s.state === 'published' && (
                <button className="secondary" onClick={() => setDecision('unlist')}>
                  {actions.unlist}
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {s.reason && <p className="studio-reason">{s.reason}</p>}
      {!!s.history?.length && (
        <details>
          <summary>
            <History size={15} /> История решений <ChevronDown size={16} />
          </summary>
          <ul>
            {s.history.map((entry, i) => (
              <li key={i}>{entry}</li>
            ))}
          </ul>
        </details>
      )}
      {decision && (
        <form
          className="studio-decision"
          onSubmit={(e) => {
            e.preventDefault()
            void send(decision, String(new FormData(e.currentTarget).get('reason')).trim())
          }}
        >
          {decision === 'approve' && (
            <p className="studio-verify">
              {s.excerpt
                ? 'Продавец указал, что это учебный фрагмент. Сверьте начало и конец отрывка в PDF и MIDI.'
                : 'Пометки о фрагменте нет. Проверьте, что в PDF и MIDI есть вся заявленная пьеса или часть цикла.'}
            </p>
          )}
          <label>
            {decision === 'approve' ? 'Комментарий для продавца (необязательно)' : 'Причина для продавца'}
            <textarea
              autoFocus
              className="field"
              name="reason"
              maxLength={1000}
              rows={2}
              required={decision !== 'approve'}
            />
          </label>
          <div className="studio-actions">
            <button className="primary" disabled={busy}>
              {decision === 'approve' ? 'Опубликовать' : actions[decision]}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setDecision(null)
                setError('')
              }}
            >
              Отмена
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </article>
  )
}
