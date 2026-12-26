export const firstDate = '1970-01-01'
export const lastDate = '9999-12-30'

function validDate(value: string) {
  const date = new Date(value + 'T00:00:00Z')
  return (
    value >= firstDate &&
    value <= lastDate &&
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  )
}

// Calendar dates in the form are inclusive. The API expects a half-open UTC period.
export function orderPeriod(start: string, end: string) {
  if (!start && !end) return {}
  if (!start || !end) return { error: 'Укажите обе даты или очистите период.' }
  if (!validDate(start) || !validDate(end)) return { error: 'Проверьте даты периода.' }
  if (start > end) return { error: 'Дата окончания раньше даты начала.' }
  const from = start + 'T00:00:00Z'
  const until = new Date(end + 'T00:00:00Z')
  until.setUTCDate(until.getUTCDate() + 1)
  if (until.getTime() - Date.parse(from) > 366 * 86400000) {
    return { error: 'Выберите период не длиннее 366 дней.' }
  }
  return { from, until: until.toISOString() }
}
