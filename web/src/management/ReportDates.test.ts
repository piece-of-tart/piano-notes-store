import { describe, it, expect } from 'vitest'
import { recentDays, reportQuery } from './ReportDates'

describe('Период отчёта', () => {
  it('включает весь последний день UTC и 29 февраля', () => {
    const dates = recentDays(7, new Date('2024-03-02T01:00:00+03:00'))
    expect(dates).toEqual({ start: '2024-02-24', end: '2024-03-01' })
    const range = new URLSearchParams(reportQuery(dates))
    expect(range.get('from')).toBe('2024-02-24T00:00:00Z')
    expect(range.get('until')).toBe('2024-03-02T00:00:00.000Z')
  })
  it('не запрашивает отчёт без полного периода', () => {
    expect(reportQuery({ start: '', end: '' })).toBe('')
    expect(reportQuery({ start: '2024-03-01', end: '2024-02-29' })).toBe('')
  })
})
