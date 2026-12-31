import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { price, type Schema } from '../shared'
import { useResource } from '../shared/useResource'
import { recentDays, ReportDates, reportQuery } from './ReportDates'

type Report = Schema['AdminAnalytics']

const number = new Intl.NumberFormat('ru-RU')
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const calendarDate = (date: string) => shortDate.format(new Date(date))

function Revenue({ days }: { days: Report['days'] }) {
  const max = Math.max(...days.map((d) => d.gross))
  return (
    <section className="mg-panel mg-revenue">
      <h3>Выручка по дням</h3>
      {max > 0 ? (
        <>
          <div className="mg-scale">{price(max)}</div>
          <div className="mg-chart" aria-hidden="true">
            {days.map((day) => (
              <div
                key={day.date}
                title={calendarDate(day.date) + ' · ' + price(day.gross)}
                style={{ height: (day.gross / max) * 100 + '%' }}
              />
            ))}
          </div>
          <div className="mg-scale">
            {[...new Set([days[0], days[Math.floor(days.length / 2)], days[days.length - 1]])].map((day) => (
              <span key={day.date}>{calendarDate(day.date)}</span>
            ))}
          </div>
        </>
      ) : (
        <p className="muted">За выбранный период оплат нет.</p>
      )}
      <details>
        <summary>Показать данные по дням</summary>
        <div className="mg-table-scroll">
          <table aria-label="Поступления по дням">
            <thead>
              <tr>
                <th>Дата (UTC)</th>
                <th>Оплаты</th>
                <th>Выручка</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date}>
                  <td>{day.date}</td>
                  <td>{day.paid}</td>
                  <td>{price(day.gross)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

function Summary({ data }: { data: Report }) {
  const metrics = [
    ['Выручка', price(data.gross)],
    ['Оплаты', number.format(data.paid)],
    ['Покупатели', number.format(data.buyers)],
    ['Средний чек', data.paid ? price(Math.round(data.gross / data.paid)) : '—'],
  ]
  return (
    <>
      <dl className="mg-metrics" aria-label="По дате оплаты">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mg-split">
        <Revenue days={data.days} />
        <section className="mg-panel">
          <h3>Лидеры продаж</h3>
          <p className="muted">Пять изданий с наибольшей выручкой</p>
          {data.top.length ? (
            <ol className="mg-ranking">
              {data.top.map((entry, i) => (
                <li key={entry.scoreId}>
                  <span className="muted">{i + 1}</span>
                  <span>
                    {entry.title}
                    <small>{entry.units} шт.</small>
                    {data.top.some(
                      (other) => other.scoreId !== entry.scoreId && other.title === entry.title,
                    ) && <small>ID {entry.scoreId}</small>}
                  </span>
                  <strong>{price(entry.gross)}</strong>
                </li>
              ))}
            </ol>
          ) : (
            <p>Пока нет проданных изданий.</p>
          )}
        </section>
      </div>
      <section className="mg-panel">
        <h3>Заказы по дате создания</h3>
        <p className="muted">Текущий статус заказов, оформленных за выбранный период.</p>
        <dl className="mg-counts">
          <div>
            <dt>Создано</dt>
            <dd>{data.created}</dd>
          </div>
          <div>
            <dt>Ожидают оплаты</dt>
            <dd>{data.pending}</dd>
          </div>
          <div>
            <dt>Отменено</dt>
            <dd>{data.cancelled}</dd>
          </div>
        </dl>
      </section>
    </>
  )
}

export function Analytics({ account }: { account: string }) {
  const [dates, setDates] = useState(() => recentDays(30))
  const query = reportQuery(dates)
  const { data, error, refresh } = useResource<Report>(
    query && '/admin/analytics' + query,
    undefined,
    account,
  )
  return (
    <section className="mg-stack" aria-label="Аналитика">
      <div className="mg-row">
        <h2>Аналитика</h2>
        <button className="link" onClick={refresh}>
          <RefreshCw />
          Обновить
        </button>
      </div>
      <div className="mg-filters">
        <ReportDates dates={dates} onChange={setDates} />
        <div className="mg-row">
          {[7, 30, 90].map((days) => (
            <button
              key={days}
              className="secondary"
              aria-pressed={query === reportQuery(recentDays(days))}
              onClick={() => setDates(recentDays(days))}
            >
              {days} дней
            </button>
          ))}
        </div>
      </div>
      <p className="muted">По дате оплаты, включая оба дня. Выручка до вычета комиссий.</p>
      {error ? (
        <p role="alert" className="mg-error">
          {error}
        </p>
      ) : data ? (
        <Summary data={data} />
      ) : query ? (
        <p role="status">Собираем отчёт…</p>
      ) : null}
    </section>
  )
}
