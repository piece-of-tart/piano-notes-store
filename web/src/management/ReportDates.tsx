import { firstDate, lastDate, orderPeriod } from './period'

export type Dates = { start: string; end: string }
export function recentDays(days: number, now = new Date()): Dates {
  const start = new Date(now)
  start.setUTCDate(start.getUTCDate() - days + 1)
  return { start: start.toISOString().slice(0, 10), end: now.toISOString().slice(0, 10) }
}

export function reportQuery({ start, end }: Dates) {
  const { from, until } = orderPeriod(start, end)
  return from && until ? '?' + new URLSearchParams({ from, until }) : ''
}

export function ReportDates({
  dates,
  onChange,
  disabled = false,
  required = true,
}: {
  dates: Dates
  onChange: (dates: Dates) => void
  disabled?: boolean
  required?: boolean
}) {
  const { error } = orderPeriod(dates.start, dates.end)
  return (
    <>
      {(['start', 'end'] as const).map((field) => (
        <label key={field}>
          {field === 'start' ? 'С даты (UTC)' : 'По дату (UTC)'}
          <input
            type="date"
            className="field"
            min={firstDate}
            max={lastDate}
            required={required}
            value={dates[field]}
            disabled={disabled}
            onChange={(e) => onChange({ ...dates, [field]: e.target.value })}
          />
        </label>
      ))}
      {error && (
        <p className="mg-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
