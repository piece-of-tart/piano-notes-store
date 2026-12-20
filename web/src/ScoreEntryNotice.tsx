import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { ApiError } from './shared'
import './scoreEntry.css'

export type EntryIssue = {
  id: string
  kind: 'missing' | 'temporary' | 'invalid' | 'session'
}

export function entryIssue(id: string, error: unknown): EntryIssue {
  const status = error instanceof ApiError ? error.status : 0
  if (status === 400) return { id, kind: 'invalid' }
  if (status === 403 || status === 404) return { id, kind: 'missing' }
  if (status === 409) return { id, kind: 'session' }
  return { id, kind: 'temporary' }
}

export function ScoreEntryNotice({
  issue,
  fromRequests,
  fromTechnique,
  guest,
  signIn,
  retry,
  close,
}: {
  issue: EntryIssue
  fromRequests?: boolean
  fromTechnique?: boolean
  guest: boolean
  signIn: () => void
  retry: () => void
  close: () => void
}) {
  const node = useRef<HTMLElement>(null)
  useEffect(() => {
    if (fromRequests || fromTechnique || document.activeElement === document.body) node.current?.focus()
  }, [issue, fromRequests, fromTechnique])
  // A missing edition, an unlisted purchase and a draft look alike to a guest.
  const explanation = {
    invalid: 'Проверьте ссылку или попросите новую.',
    temporary: 'Не удалось получить ответ от магазина. Проверьте соединение и попробуйте ещё раз.',
    session: 'Аккаунт изменился. Обновите страницу для проверки доступа.',
    missing: fromTechnique
      ? 'Бесплатный разбор сейчас недоступен. Вы можете вернуться к выбранной пьесе.'
      : fromRequests
        ? 'Этого издания больше нет в каталоге. Заявка сохранена. Купленные ноты доступны в библиотеке.'
        : guest
          ? 'Проверьте ссылку. Если уже покупали ноты, войдите в свой аккаунт.'
          : 'Проверьте ссылку и убедитесь, что вошли в тот аккаунт, где покупали ноты.',
  }
  return (
    <section
      className="wrap score-entry"
      aria-label="Ссылка на ноты"
      ref={node}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
    >
      <div role="alert">
        <strong>{fromTechnique ? 'Не удалось открыть упражнение' : 'Не удалось открыть пьесу'}</strong>
        <p>{explanation[issue.kind]}</p>
      </div>
      {issue.kind === 'missing' && fromTechnique && (
        <button className="secondary" type="button" onClick={close}>
          Вернуться к пьесе
        </button>
      )}
      {issue.kind === 'missing' && guest && !fromTechnique && (
        <button className="secondary" type="button" onClick={signIn}>
          Войти и проверить
        </button>
      )}
      {issue.kind === 'temporary' && (
        <button className="secondary" type="button" onClick={retry}>
          Повторить
        </button>
      )}
      {issue.kind === 'session' && (
        <button className="secondary" type="button" onClick={() => location.reload()}>
          Обновить страницу
        </button>
      )}
      <button className="icon" type="button" aria-label="Закрыть сообщение о ссылке" onClick={close}>
        <X />
      </button>
    </section>
  )
}
