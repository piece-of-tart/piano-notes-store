import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Schema } from '../shared'
import { useResource } from '../shared/useResource'

const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC' })
const labels: Record<string, string> = {
  'sales.pause': 'Пауза продаж',
  'sales.resume': 'Возобновление продаж',
  'order.cancel': 'Отмена заказа',
  'account.update': 'Изменение доступа',
}

export function Events({ account }: { account: string }) {
  const [page, setPage] = useState(1)
  const { data, error, refresh } = useResource<Schema['AdminEvents']>(
    '/admin/events?page=' + page,
    undefined,
    account,
  )
  return (
    <section className="mg-stack">
      <div className="mg-row">
        <h2>Журнал действий</h2>
        <button
          className="link"
          onClick={() => {
            setPage(1)
            refresh()
          }}
        >
          <RefreshCw />
          Обновить
        </button>
      </div>
      <p className="muted">Изменения через панель и командную строку (CLI). Время указано в UTC.</p>
      {error ? (
        <p className="mg-error" role="alert">
          {error}
        </p>
      ) : !data ? (
        <p role="status">Загружаем журнал…</p>
      ) : (
        <>
          {data.items.length ? (
            <ol className="mg-events mg-panel">
              {data.items.map((event) => (
                <li key={event.id}>
                  <div>
                    <time dateTime={event.createdAt}>{date.format(new Date(event.createdAt))}</time>
                    <small>{event.actor}</small>
                  </div>
                  <div>
                    <strong>{labels[event.action] || event.action}</strong>
                    {event.target !== 'sales' && <small>ID {event.target}</small>}
                  </div>
                  <p>{event.detail}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p>На этой странице пока нет записей.</p>
          )}
          {(page > 1 || data.total > 20) && (
            <div className="mg-row">
              <button className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Назад
              </button>
              <span>
                Страница {page} из {Math.ceil(data.total / 20)}
              </span>
              <button
                className="secondary"
                disabled={page * 20 >= data.total}
                onClick={() => setPage(page + 1)}
              >
                Далее
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
