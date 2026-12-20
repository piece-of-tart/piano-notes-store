import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, CheckCircle2, Clock, ReceiptText, XCircle } from 'lucide-react'
import { api, editionCredit, levels, type Order, price } from './shared'
import './orders.css'

const states = {
  pending: { icon: Clock, label: 'Ожидает оплаты' },
  paid: { icon: CheckCircle2, label: 'Оплачен' },
  cancelled: { icon: XCircle, label: 'Отменён' },
  failed: { icon: XCircle, label: 'Ошибка оплаты' },
}
const created = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })

export function OrderEdition({ order }: { order: Order }) {
  return (
    <p className="order-edition">
      {order.composer}
      {editionCredit(order) && ' · ' + editionCredit(order)}
      <br />
      {levels[order.level]} уровень · PDF, {order.pages} стр. · MIDI
    </p>
  )
}

export function purchasedScore(order: Order) {
  return '/library?score=' + encodeURIComponent(order.scoreId)
}

export function Orders({ go }: { go: (path: string) => void }) {
  const [orders, setOrders] = useState<Order[]>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    const { signal } = request
    api<Order[]>('/orders', { signal })
      .then((data) => {
        if (!signal.aborted) setOrders(data)
      })
      .catch((e) => {
        if (!signal.aborted) setError(e.message)
      })
    return () => request.abort()
  }, [retry])

  return (
    <section className="wrap order-history">
      <h1>Мои заказы</h1>
      {error ? (
        <div className="empty">
          <p role="alert" className="error">
            {error}
          </p>
          <button
            className="secondary"
            onClick={() => {
              setError('')
              setRetry((n) => n + 1)
            }}
          >
            Повторить
          </button>
        </div>
      ) : !orders ? (
        <div className="empty" role="status">
          Загружаем заказы…
        </div>
      ) : !orders.length ? (
        <div className="empty">
          <ReceiptText aria-hidden />
          <h3>У вас пока нет заказов</h3>
          <p>Здесь появятся ваши покупки и заказы, ожидающие оплаты.</p>
          <button className="secondary" onClick={() => go('/')}>
            Перейти в каталог
          </button>
        </div>
      ) : (
        <ol className="orders-list">
          {orders.map((order) => {
            const { icon: StatusIcon, label } = states[order.status]
            return (
              <li key={order.id}>
                <div>
                  <time className="muted" dateTime={order.createdAt}>
                    {created.format(new Date(order.createdAt))}
                  </time>
                  <h2>{order.title}</h2>
                  <OrderEdition order={order} />
                </div>
                <span className={'order-status ' + order.status}>
                  <StatusIcon size={16} aria-hidden />
                  {label}
                </span>
                <strong>{price(order.amount)}</strong>
                {order.status === 'pending' && (
                  <button className="primary" onClick={() => go(order.paymentUrl)}>
                    Продолжить оплату <ArrowRight aria-hidden />
                  </button>
                )}
                {order.status === 'paid' && (
                  <button className="secondary" onClick={() => go(purchasedScore(order))}>
                    <BookOpen aria-hidden /> Открыть ноты
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
