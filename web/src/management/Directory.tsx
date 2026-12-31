import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { api, ApiError, type Schema } from '../shared'
import { useResource, useSearch } from '../shared/useResource'
import { orderPeriod } from './period'
import { ReportDates, type Dates } from './ReportDates'
import './directory.css'

const pageSize = 20

type Page = Schema['AdminUsers'] | Schema['AdminOrders']
type Item<T extends Page> = T['items'][number]
type Mutation = Schema['AdminCancellation'] | Schema['AdminAccessChange']
export type Editor = {
  busy: boolean
  error: string
  close: () => void
  save: (body: Mutation, message: string) => Promise<void>
}
type Props<T extends Page> = {
  account: string
  kind: 'users' | 'orders'
  searchLabel: string
  placeholder: string
  options: Record<string, string>
  columns: { label: string; cell: (item: Item<T>, select: () => void) => ReactNode }[]
  editor: (item: Item<T>, controls: Editor) => ReactNode
  hint?: string
}

export function Directory<T extends Page>({
  account,
  kind,
  searchLabel,
  placeholder,
  options,
  columns,
  editor,
  hint,
}: Props<T>) {
  const orders = kind === 'orders'
  const title = orders ? 'Заказы' : 'Пользователи'
  const filterLabel = orders ? 'Фильтр по статусу' : 'Фильтр по роли'
  const endpoint = '/admin/' + kind
  const { query, setQuery, value } = useSearch()
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [dates, setDates] = useState<Dates>({ start: '', end: '' })
  const [selected, setSelected] = useState<Item<T>>()
  const [notice, setNotice] = useState<{ text: string; conflict?: boolean }>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const request = useRef<AbortController | null>(null)
  const top = useRef<HTMLElement>(null)

  useEffect(() => () => request.current?.abort(), [])

  const { start, end } = dates
  const period = orderPeriod(start, end)
  const params = new URLSearchParams({ page: String(page) })
  if (value) params.set('q', value)
  if (filter) params.set(orders ? 'status' : 'role', filter)
  if (period.from && period.until) {
    params.set('from', period.from)
    params.set('until', period.until)
  }
  const waiting = query.trim() !== value || period.error
  const { data, error, refresh } = useResource<T>(waiting ? '' : endpoint + '?' + params, undefined, account)
  const pages = Math.ceil((data?.total ?? 0) / pageSize)

  function changePage(next: number) {
    setNotice(undefined)
    setPage(next)
    top.current?.scrollIntoView({ block: 'start' })
  }

  function reset() {
    setQuery('')
    setFilter('')
    setDates({ start: '', end: '' })
    setPage(1)
    setNotice(undefined)
  }

  function close() {
    if (request.current) return
    setSelected(undefined)
    setFailure('')
  }

  async function save(body: Mutation, message: string) {
    if (!selected || request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setFailure('')
    try {
      await api(endpoint + '/' + selected.id + (orders ? '/cancel' : ''), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Piano-Account': account },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      setNotice({ text: message })
    } catch (e) {
      if (controller.signal.aborted) return
      if (!(e instanceof ApiError && e.status === 409)) {
        setFailure((e as Error).message)
        return
      }
      setNotice({
        conflict: true,
        text: orders
          ? 'Статус заказа уже изменился. Проверьте обновлённый список.'
          : 'Права пользователя уже изменились. Проверьте обновлённый список.',
      })
    } finally {
      request.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
    close()
    refresh()
  }

  return (
    <section className="mg-panel mg-directory" ref={top} aria-label={title}>
      <div className="mg-dir-heading">
        <h2>{title}</h2>
        <button
          className="secondary"
          disabled={!!waiting}
          onClick={() => {
            setNotice(undefined)
            refresh()
          }}
        >
          <RefreshCw aria-hidden />
          Обновить список
        </button>
      </div>
      {hint && <p className="muted">{hint}</p>}
      <div
        className="mg-dir-filters"
        onChange={() => {
          setPage(1)
          setNotice(undefined)
        }}
      >
        <label>
          {searchLabel}
          <input
            type="search"
            className="field"
            placeholder={placeholder}
            maxLength={200}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label>
          {filterLabel}
          <select
            className="field"
            aria-label={filterLabel}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">{orders ? 'Все статусы' : 'Все роли'}</option>
            {Object.entries(options).map(([key, name]) => (
              <option value={key} key={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {orders && <ReportDates dates={dates} onChange={setDates} required={false} />}
        <button className="link" disabled={!query && !filter && !start && !end} onClick={reset}>
          Сбросить фильтры
        </button>
      </div>
      {notice && (
        <p role={notice.conflict ? 'alert' : 'status'} className={notice.conflict ? 'mg-error' : 'mg-notice'}>
          {notice.text}
        </p>
      )}
      {period.error ? null : error ? (
        <div>
          <p role="alert" className="mg-error">
            {error}
          </p>
          <button className="secondary" onClick={refresh}>
            Повторить
          </button>
        </div>
      ) : !data ? (
        <p className="muted" role="status">
          Загружаем список…
        </p>
      ) : !data.items.length ? (
        <div>
          <p className="muted" role="status">
            {page > 1 ? 'На этой странице больше нет записей.' : 'Ничего не найдено.'}
          </p>
          {page > 1 && (
            <button className="secondary" onClick={() => changePage(1)}>
              На первую страницу
            </button>
          )}
        </div>
      ) : (
        <>
          <p className="muted" role="status">
            Найдено записей: {data.total}
          </p>
          <table aria-label={title} className={'mg-dir-table mg-dir-' + kind}>
            <thead>
              <tr>
                {columns.map(({ label }) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  {columns.map(({ label, cell }) => (
                    <td key={label} data-label={label}>
                      <div>{cell(item, () => setSelected(item))}</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="mg-dir-pages">
              <button className="secondary" disabled={page === 1} onClick={() => changePage(page - 1)}>
                <ChevronLeft aria-hidden />
                Назад
              </button>
              <span>
                {data.page} из {pages}
              </span>
              <button className="secondary" disabled={page >= pages} onClick={() => changePage(page + 1)}>
                Далее
                <ChevronRight aria-hidden />
              </button>
            </div>
          )}
        </>
      )}
      {selected && editor(selected, { busy, error: failure, close, save })}
    </section>
  )
}
