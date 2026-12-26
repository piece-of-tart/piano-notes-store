import { useState } from 'react'
import { price, type Schema } from '../shared'
import { Modal } from '../shared/Modal'
import { Directory, type Editor } from './Directory'

type Order = Schema['AdminOrder']
const statuses: Record<Order['status'], string> = {
  pending: 'Ожидает оплаты',
  paid: 'Оплачен',
  failed: 'Ошибка оплаты',
  cancelled: 'Отменён',
}
const utc = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', dateStyle: 'short', timeStyle: 'short' })

export function cancellation(
  order: Order,
  simulationEnabled: boolean,
  text: string,
): Schema['AdminCancellation'] | undefined {
  if (!simulationEnabled || order.status !== 'pending') return
  const reason = text.trim()
  if (!reason || reason.includes('\0') || Array.from(reason).length > 300) return
  return { reason }
}

function CancelEditor({
  order,
  simulationEnabled,
  controls: { close, save, busy, error },
}: {
  order: Order
  simulationEnabled: boolean
  controls: Editor
}) {
  const [reason, setReason] = useState('')
  const change = cancellation(order, simulationEnabled, reason)
  const length = Array.from(reason.trim()).length
  return (
    <Modal title="Отменить заказ" close={close}>
      <div className="mg-dir-editor">
        <h2>Отменить заказ</h2>
        <p>
          <strong>
            {order.title} · {price(order.amount)}
          </strong>
          <br />
          {order.buyerEmail}
          <br />
          <small className="muted">ID {order.id}</small>
        </p>
        <p>Покупатель больше не сможет оплатить этот заказ. Отмену нельзя будет отозвать.</p>
        <label>
          Причина отмены
          <textarea
            className="field"
            rows={3}
            required
            value={reason}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <small className={length > 300 ? 'mg-dir-warning' : 'muted'}>
          Запись останется в журнале. {length} из 300 знаков.
        </small>
        {error && (
          <p role="alert" className="mg-error">
            {error}
          </p>
        )}
        <button
          type="button"
          className="primary mg-danger"
          disabled={busy || !change}
          onClick={() => change && save(change, 'Заказ ' + order.id + ' отменён.')}
        >
          {busy ? 'Отменяем…' : 'Подтвердить отмену'}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={close}>
          Оставить заказ
        </button>
      </div>
    </Modal>
  )
}

export function Orders({ account, simulationEnabled }: { account: string; simulationEnabled: boolean }) {
  return (
    <Directory<Schema['AdminOrders']>
      key={account}
      account={account}
      kind="orders"
      searchLabel="Поиск заказов"
      placeholder="ID, покупатель, продавец или издание"
      options={statuses}
      hint={
        'Даты создания заказов включительно, до 366 дней.' +
        (simulationEnabled ? '' : ' Для отмены заказа требуется подтверждение платёжного провайдера.')
      }
      columns={[
        {
          label: 'Заказ',
          cell: (order) => (
            <>
              <time dateTime={order.createdAt}>{utc.format(new Date(order.createdAt))} UTC</time>
              <small className="muted">ID {order.id}</small>
            </>
          ),
        },
        {
          label: 'Издание',
          cell: (order) => (
            <>
              <strong>{order.title}</strong>
              <span>{order.composer}</span>
              <small className="muted">ID {order.scoreId}</small>
            </>
          ),
        },
        {
          label: 'Участники',
          cell: (order) => (
            <>
              <small className="muted">Покупатель</small>
              <span>{order.buyerEmail}</span>
              <small className="muted">Продавец</small>
              <span>{order.sellerEmail}</span>
            </>
          ),
        },
        {
          label: 'Оплата',
          cell: (order) => (
            <>
              <strong>{price(order.amount)}</strong>
              <span>{statuses[order.status]}</span>
              {order.paidAt && (
                <time className="muted" dateTime={order.paidAt}>
                  {utc.format(new Date(order.paidAt))} UTC
                </time>
              )}
            </>
          ),
        },
        {
          label: 'Действие',
          cell: (order, select) =>
            order.status === 'pending' && simulationEnabled ? (
              <button className="secondary" onClick={select}>
                Отменить заказ
              </button>
            ) : (
              <span className="muted">—</span>
            ),
        },
      ]}
      editor={(order, controls) => (
        <CancelEditor order={order} simulationEnabled={simulationEnabled} controls={controls} />
      )}
    />
  )
}
