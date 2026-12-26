import { useState } from 'react'
import {
  ChartColumn,
  History,
  ReceiptText,
  UsersRound,
  FileCheck2,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react'
import { post, type Schema } from '../shared'
import { Modal } from '../shared/Modal'
import { useResource } from '../shared/useResource'
import { Analytics } from './Analytics'
import { Users } from './Users'
import { Orders } from './Orders'
import { Reconcile } from './Reconcile'
import { Events } from './Events'
import './management.css'

const sections = [
  ['Аналитика', ChartColumn],
  ['Заказы', ReceiptText],
  ['Пользователи', UsersRound],
  ['Сверка', FileCheck2],
  ['Журнал действий', History],
] as const

type Sales = Schema['AdminSales']

function SalesSwitch({ account, sales, refresh }: { account: string; sales: Sales; refresh: () => void }) {
  const [dialog, setDialog] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { paused, simulationEnabled } = sales
  const label = paused ? 'Снять паузу' : 'Приостановить продажи'
  const state = paused
    ? 'Продажи приостановлены'
    : simulationEnabled
      ? 'Продажи открыты'
      : 'Оплата недоступна'
  async function change() {
    setBusy(true)
    try {
      await post<Sales>(
        '/admin/sales',
        { paused: !paused, previousPaused: paused } satisfies Schema['AdminSalesChange'],
        account,
      )
      refresh()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <div className="mg-sales">
      <div role="status" className="mg-sales-state">
        <strong data-open={!paused && simulationEnabled}>{state}</strong>
        <span className="muted">{simulationEnabled ? 'Симуляция оплаты' : 'Провайдер не подключён'}</span>
      </div>
      <button className="secondary" onClick={() => setDialog(true)}>
        {paused ? <Play /> : <Pause />} {label}
      </button>
      <button className="icon" aria-label="Обновить статус продаж" onClick={refresh}>
        <RefreshCw />
      </button>
      {dialog && (
        <Modal
          title={label}
          close={() => {
            if (!busy) {
              setDialog(false)
              if (error) refresh()
            }
          }}
        >
          <div className="mg-confirm">
            <h2>{label}?</h2>
            <p>
              {paused
                ? 'Это снимет ручную блокировку новых заказов.'
                : 'Покупатели не смогут создавать новые заказы. Оформленные ранее заказы и доступ к покупкам сохранятся.'}
            </p>
            {!simulationEnabled && (
              <p>
                Платёжный провайдер не подключён. Даже после снятия паузы оформление заказов останется
                недоступным.
              </p>
            )}
            {error ? (
              <>
                <p className="mg-error" role="alert">
                  {error}
                </p>
                <button className="secondary" onClick={refresh}>
                  Обновить статус
                </button>
              </>
            ) : (
              <div className="mg-row">
                <button className={paused ? 'primary' : 'primary mg-danger'} disabled={busy} onClick={change}>
                  {busy ? 'Сохраняем…' : paused ? 'Подтвердить возобновление' : 'Подтвердить паузу'}
                </button>
                <button className="secondary" disabled={busy} onClick={() => setDialog(false)}>
                  Отмена
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}

export default function Management({ account }: { account: string }) {
  const [active, setActive] = useState<(typeof sections)[number][0]>('Аналитика')
  const { data: sales, error, refresh } = useResource<Sales>('/admin/sales', undefined, account)
  return (
    <div className="wrap management">
      <div className="mg-row mg-heading">
        <h1>Управление магазином</h1>
        {sales && <SalesSwitch account={account} sales={sales} refresh={refresh} />}
      </div>
      {error && (
        <p className="mg-error" role="alert">
          {error}{' '}
          <button className="link" onClick={refresh}>
            Обновить статус продаж
          </button>
        </p>
      )}
      <nav className="mg-nav" aria-label="Управление магазином">
        {sections.map(([title, Icon]) => (
          <button
            key={title}
            aria-current={active === title ? 'page' : undefined}
            onClick={() => setActive(title)}
          >
            <Icon aria-hidden="true" />
            {title}
          </button>
        ))}
      </nav>
      {active === 'Аналитика' && <Analytics account={account} />}
      {active === 'Пользователи' && <Users account={account} />}
      {active === 'Заказы' && (
        <Orders account={account} simulationEnabled={sales?.simulationEnabled === true} />
      )}
      {active === 'Сверка' && <Reconcile account={account} />}
      {active === 'Журнал действий' && <Events account={account} />}
    </div>
  )
}
