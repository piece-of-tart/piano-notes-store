import { useMemo, useState } from 'react'
import { ArrowRight, BookOpenCheck, NotebookPen, Plus } from 'lucide-react'
import type { Score } from '../shared'
import { maxNote, readEntry, updatePlan, useRevision } from './entries'
import './study.css'

type Target = { account: string; score: Score }
export const writeError = 'Не удалось сохранить изменения. Проверьте доступ к хранилищу браузера.'

export function Notes({ account, score, note }: Target & { note: string }) {
  const [draft, setDraft] = useState<string>()
  const [warning, setWarning] = useState('')
  if (draft === undefined)
    return (
      <button className="link study-note" type="button" onClick={() => setDraft(note)}>
        <NotebookPen size={16} /> {note ? 'Изменить заметку' : 'Заметка'}
      </button>
    )
  const cancel = () => {
    setWarning('')
    setDraft(undefined)
  }
  return (
    <form
      className="study-editor"
      onSubmit={(event) => {
        event.preventDefault()
        try {
          updatePlan(account, score.id, { note: draft })
          cancel()
        } catch {
          setWarning(writeError)
        }
      }}
    >
      <label>
        Что повторить в следующий раз
        <textarea
          autoFocus
          value={draft}
          maxLength={maxNote}
          rows={3}
          placeholder="Например, сыграть такты 5–8 левой рукой в медленном темпе"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              cancel()
            }
          }}
        />
      </label>
      <div>
        <button type="submit" className="primary" disabled={!note && !draft.trim()}>
          {note && !draft.trim() ? 'Удалить заметку' : 'Сохранить заметку'}
        </button>
        <button type="button" className="link" onClick={cancel}>
          Отмена
        </button>
        <small>
          {draft.length} / {maxNote}
        </small>
      </div>
      {warning && <p role="alert">{warning}</p>}
    </form>
  )
}

export function StudyTools({ score, account, go }: Target & { go: (path: string) => void }) {
  const local = useRevision(account)
  const entry = useMemo(() => readEntry(local.account, score), [local, score])
  const [warning, setWarning] = useState('')
  function add() {
    try {
      updatePlan(account, score.id, { played: false })
      setWarning('')
    } catch {
      setWarning(writeError)
    }
  }
  return (
    <div className="score-study">
      {entry ? (
        <button className="link" type="button" onClick={() => go('/practice')}>
          <BookOpenCheck size={17} /> {entry.played ? 'Сыграно' : 'В занятиях'} <ArrowRight size={15} />
        </button>
      ) : (
        <button type="button" className="link" onClick={add}>
          <Plus size={17} />
          Добавить в занятия
        </button>
      )}
      <Notes score={score} account={account} note={entry?.note ?? ''} />
      {entry?.note && (
        <p className="personal-note" dir="auto">
          {entry.note}
        </p>
      )}
      {warning && <p role="alert">{warning}</p>}
    </div>
  )
}
