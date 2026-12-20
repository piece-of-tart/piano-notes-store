import { useEffect, useRef, useState } from 'react'
import { Plus, RefreshCw } from 'lucide-react'
import { api, editionCredit, price, levels, type User, type Score, type Order } from '../shared'
import { RequestSummary } from '../Requests'
import { CorrectionQueue, type OpenEdition } from '../corrections/CorrectionQueue'
import { EditionForm, type Editor } from './EditionForm'
import { Edition } from './Edition'
import { states } from './edition'
import './studio.css'

type StudioProps = { user: User; openScore: OpenEdition }

function Sales({ orders }: { orders: Order[] }) {
  if (!orders.length) return <p className="studio-empty">Здесь появятся оплаченные заказы.</p>
  return (
    <section className="studio-sales">
      <h2>Сумма продаж · {price(orders.reduce((sum, o) => sum + o.amount, 0))}</h2>
      <p className="muted">Тестовые платежи без реальных списаний и выплат.</p>
      {orders.map((order) => (
        <article key={order.id}>
          <div>
            <strong>{order.title}</strong>
            <p className="muted">
              {levels[order.level]} уровень{editionCredit(order) && ' · ' + editionCredit(order)}
            </p>
            <p className="muted">
              Заказ № {order.id.slice(0, 8)} ·{' '}
              {new Date(order.createdAt).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
          </div>
          <b>{price(order.amount)}</b>
        </article>
      ))}
    </section>
  )
}

export function Studio({ user, openScore }: StudioProps) {
  const moderator = user.role === 'moderator'
  const [tab, setTab] = useState(moderator ? 'queue' : 'all')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [scores, setScores] = useState<Score[]>([])
  const [sales, setSales] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const header = useRef<HTMLDivElement>(null)
  function refresh() {
    setRevision((n) => n + 1)
  }
  function showEditor(value: Editor | null) {
    setEditor(value)
    setNotice('')
    header.current?.scrollIntoView()
  }

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    let timer: number | undefined
    async function load() {
      try {
        if (tab === 'sales') {
          const result = await api<Order[]>('/sales', { signal })
          if (signal.aborted) return
          setSales(result)
        } else {
          const result = await api<Score[]>(moderator ? '/moderation' : '/studio', { signal })
          if (signal.aborted) return
          setScores(result)
          if (result.some((s) => s.state === 'processing')) timer = window.setTimeout(() => void load(), 1500)
        }
        setError('')
      } catch (e) {
        if (!signal.aborted) setError((e as Error).message)
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }
    if (!editor && tab !== 'requests' && tab !== 'corrections') void load()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [moderator, user.id, revision, tab, editor])

  const queue = scores.filter((s) => s.state === 'in_review')
  const active = scores.filter((s) => s.state === 'published')
  const pending = scores.filter((s) => !['published', 'unlisted'].includes(s.state))
  const tabs: [string, string, Score[]][] = moderator
    ? [
        ['queue', 'На проверке', queue],
        ['active', 'В продаже', active],
        ['requests', 'Заявки', []],
        ['corrections', 'Замечания', []],
      ]
    : [
        ['all', 'Мои ноты', scores],
        ['pending', 'В работе', pending],
        ['sales', 'Продажи', []],
        ['corrections', 'Замечания', []],
      ]
  const rows = tabs.find(([name]) => name === tab)?.[2] || []
  if (user.role === 'buyer')
    return (
      <div className="wrap studio">
        <h1>Нет доступа к кабинету</h1>
      </div>
    )
  return (
    <div className="wrap studio" ref={header}>
      {editor ? (
        <EditionForm
          source={editor.source}
          arrange={editor.arrange}
          back={() => showEditor(null)}
          saved={(s) => {
            showEditor(null)
            setTab('all')
            setScores((old) => [s, ...old.filter((i) => i.id !== s.id)])
            setNotice(
              s.state === 'draft'
                ? 'Черновик сохранён.'
                : s.state === 'ready'
                  ? 'Изменения сохранены. Издание можно отправить на проверку.'
                  : 'Издание сохранено. После обработки отправьте его на проверку.',
            )
          }}
        />
      ) : (
        <>
          <div className="studio-heading">
            <h1>{moderator ? 'Модерация' : 'Кабинет продавца'}</h1>
            {!moderator && (
              <button className="primary" onClick={() => showEditor({})}>
                <Plus size={19} /> Добавить ноты
              </button>
            )}
          </div>
          <div className="studio-tabs">
            {tabs.map(([name, label, list]) => (
              <button
                key={name}
                aria-pressed={tab === name}
                onClick={() => {
                  setTab(name)
                  setLoading(true)
                  setNotice('')
                  refresh()
                }}
              >
                {label}
                {name !== 'sales' && name !== 'requests' && name !== 'corrections' && (
                  <span>{list.length}</span>
                )}
              </button>
            ))}
            <button
              className="studio-sync"
              onClick={() => {
                setLoading(true)
                setNotice('')
                refresh()
              }}
              aria-label="Обновить список"
              title="Обновить"
            >
              <RefreshCw size={17} />
            </button>
          </div>
          {notice && (
            <p className="studio-notice" role="status">
              {notice}
            </p>
          )}
          {error && tab !== 'requests' && tab !== 'corrections' && (
            <p className="error" role="alert">
              {error}{' '}
              <button className="studio-link" onClick={refresh}>
                Повторить
              </button>
            </p>
          )}
          {tab === 'corrections' ? (
            <CorrectionQueue key={user.id + ':' + revision} user={user} openScore={openScore} />
          ) : moderator && tab === 'requests' ? (
            <RequestSummary key={revision} />
          ) : loading ? (
            <p className="studio-empty" role="status">
              Загрузка…
            </p>
          ) : tab === 'sales' ? (
            <Sales orders={sales} />
          ) : rows.length ? (
            rows.map((s) => (
              <Edition
                key={s.id}
                score={s}
                moderator={moderator}
                openScore={openScore}
                edit={(source, arrange) => showEditor({ source, arrange })}
                updated={(result) => {
                  setScores((old) => old.map((item) => (result.id === item.id ? result : item)))
                  setNotice(
                    '«' +
                      result.title +
                      '» · ' +
                      (result.state === 'draft' ? 'Возвращено продавцу' : states[result.state]),
                  )
                  refresh()
                }}
              />
            ))
          ) : (
            !error && (
              <p className="studio-empty">
                {moderator
                  ? 'В этом разделе пока нет изданий.'
                  : tab === 'pending'
                    ? 'Нет изданий в работе.'
                    : 'Добавьте первые ноты для фортепиано.'}
              </p>
            )
          )}
        </>
      )}
    </div>
  )
}
