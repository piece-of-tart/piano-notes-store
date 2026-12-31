import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FileCheck2 } from 'lucide-react'
import { api, type Schema } from '../shared'
import { recentDays, ReportDates, reportQuery } from './ReportDates'

type Report = Schema['Reconciliation']
const maxBytes = 2 * 1024 * 1024
const issueLabels: Record<Report['issues'][number]['kind'], string> = {
  duplicate: 'Повтор заказа в CSV',
  missing_in_db: 'Нет оплаты в магазине за период',
  missing_in_csv: 'Нет строки в CSV',
  amount_mismatch: 'Сумма отличается',
  currency_mismatch: 'Валюта отличается',
}

function Comparison({ report }: { report: Report }) {
  const [offset, setOffset] = useState(0)
  const { rows, orders, matched, issues } = report
  const limit = 20
  return (
    <section className="mg-panel mg-stack">
      <h3 role="status">
        {issues.length
          ? 'Найдено расхождений — ' + issues.length
          : orders
            ? 'Реестр совпадает с оплатами'
            : 'Оплат и строк в реестре нет'}
      </h3>
      <dl className="mg-counts">
        <div>
          <dt>Оплаты в магазине</dt>
          <dd>{orders}</dd>
        </div>
        <div>
          <dt>Строки CSV</dt>
          <dd>{rows}</dd>
        </div>
        <div>
          <dt>Совпадения</dt>
          <dd>{matched}</dd>
        </div>
      </dl>
      {issues.length > 0 && (
        <>
          <div className="mg-table-scroll">
            <table aria-label="Расхождения">
              <thead>
                <tr>
                  <th>Строка</th>
                  <th>Заказ в магазине</th>
                  <th>Расхождение</th>
                </tr>
              </thead>
              <tbody>
                {issues.slice(offset, offset + limit).map((issue, i) => (
                  <tr key={offset + i}>
                    <td>{issue.row ?? '—'}</td>
                    <td>{issue.orderId || '—'}</td>
                    <td>{issueLabels[issue.kind]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {issues.length > limit && (
            <div className="mg-row">
              <button className="secondary" disabled={!offset} onClick={() => setOffset(offset - limit)}>
                Назад
              </button>
              <span>
                {offset + 1}–{Math.min(offset + limit, issues.length)} из {issues.length}
              </span>
              <button
                className="secondary"
                disabled={offset + limit >= issues.length}
                onClick={() => setOffset(offset + limit)}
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

export function Reconcile({ account }: { account: string }) {
  const [dates, setDates] = useState(() => recentDays(1))
  const [file, setFile] = useState<File>()
  const [report, setReport] = useState<Report>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const query = reportQuery(dates)
  function clear() {
    setReport(undefined)
    setError('')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!file || !query || busy) return
    clear()
    setBusy(true)
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    try {
      const result = await api<Report>('/admin/reconcile' + query, {
        method: 'POST',
        headers: { 'X-Piano-Account': account, 'Content-Type': 'text/csv; charset=utf-8' },
        body: file,
        signal,
      })
      if (!signal.aborted) setReport(result)
    } catch (e) {
      if (!signal.aborted) setError((e as Error).message)
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }

  return (
    <section className="mg-stack">
      <h2>Сверка платежей</h2>
      <form className="mg-panel mg-stack" onSubmit={submit}>
        <p>
          Выберите период оплаты, включая оба дня, и реестр за те же даты. Сверка не изменяет заказы или
          доступ к нотам.
        </p>
        <div className="mg-filters">
          <ReportDates
            dates={dates}
            onChange={(next) => {
              clear()
              setDates(next)
            }}
            disabled={busy}
          />
        </div>
        <label className="mg-register">
          Реестр CSV
          <input
            type="file"
            className="field"
            accept=".csv,text/csv"
            required
            disabled={busy}
            onChange={(e) => {
              clear()
              const selected = e.target.files?.[0]
              if (selected && selected.size > maxBytes) {
                setFile(undefined)
                setError('Размер CSV превышает 2 МиБ')
              } else setFile(selected)
            }}
          />
        </label>
        <p className="muted">
          UTF-8 без BOM, до 2 МиБ. Заголовок <code>order_id,amount,currency</code>. Одна строка на заказ,
          сумма в копейках до вычета комиссий, валюта RUB.
        </p>
        {error && (
          <p className="mg-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="primary" disabled={!file || !query || busy}>
            <FileCheck2 />
            {busy ? 'Сверяем…' : 'Сверить платежи'}
          </button>
        </div>
      </form>
      {report && <Comparison report={report} />}
    </section>
  )
}
