import { useEffect, useState } from 'react'
import { api, clock, type Schema } from '../shared'

export type Correction = Schema['Correction']

export const problems = {
  notation: 'Ошибка в нотах',
  legibility: 'Плохо читается',
  audio: 'Ошибка в записи',
  mismatch: 'Звук расходится с нотами',
}

export const outcomes = {
  pending: 'На проверке',
  confirmed: 'Подтверждено',
  unverified: 'Не удалось воспроизвести',
}

export function positionLabel(ms: number) {
  const fraction = String(ms % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '')
  return clock(ms) + (fraction ? ',' + fraction : '')
}

export function placeLabel(c: Correction) {
  return [
    'Стр. ' + c.page,
    c.bar && 'такт ' + c.bar,
    c.hand && (c.hand === 'left' ? 'левая рука' : 'правая рука'),
    c.positionMs !== undefined && positionLabel(c.positionMs),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function submitCorrection(
  path: string,
  account: string,
  body: Schema['CorrectionInput'] | Schema['CorrectionDecision'],
) {
  return api<Correction>(path, {
    method: 'POST',
    headers: { 'X-Piano-Account': account, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// Each list is mounted with a key tied to both account and edition.
export function useCorrections(path: string, account: string) {
  const [items, setItems] = useState<Correction[]>()
  const [error, setError] = useState<Error>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    const { signal } = request
    api<Correction[]>(path, { signal, cache: 'no-store', headers: { 'X-Piano-Account': account } })
      .then((data) => {
        if (!signal.aborted) setItems(data)
      })
      .catch((e) => {
        if (!signal.aborted) setError(e)
      })
    return () => request.abort()
  }, [path, account, attempt])
  function retry() {
    setError(undefined)
    setAttempt((n) => n + 1)
  }
  function update(item: Correction) {
    setItems((old = []) =>
      old.some((c) => c.id === item.id) ? old.map((c) => (c.id === item.id ? item : c)) : [item, ...old],
    )
  }
  return { items, error, retry, update }
}
