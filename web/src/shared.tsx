import type { components } from './api'
export type Schema = components['schemas']
export type User = Schema['User']
export type Score = Schema['Score']
export type Order = Schema['Order']
export function editionCredit({ arranger, excerpt }: Pick<Score, 'arranger' | 'excerpt'>) {
  // Some older editorial credits already include the label in the printed text.
  return excerpt && !/^Учебный фрагмент(?: · |$)/.test(arranger)
    ? ['Учебный фрагмент', arranger].filter(Boolean).join(' · ')
    : arranger
}
export const levels = ['Все уровни', 'Начальный', 'Средний', 'Сложный']
export const price = (n: number) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n / 100)
export const clock = (ms: number) =>
  Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0')
export const mediaUrl = (s: Score, key: string) => '/api/media/' + s.id + '/' + key

export function Cover({ n }: { n: number }) {
  if (n > 12 && n <= 24) {
    const index = n - 13
    return (
      <span className="art cycle-art" aria-hidden="true">
        <span
          style={{ backgroundPosition: (index % 3) * 50 + '% ' + (Math.floor(index / 3) * 100) / 3 + '%' }}
        />
      </span>
    )
  }
  const extra = n >= 25
  const pos = n - (extra ? 25 : 1)
  return (
    <span
      aria-hidden="true"
      className={extra ? 'art cover-art' : 'art'}
      style={{ backgroundPosition: ((pos % 4) * 100) / 3 + '% ' + Math.floor(pos / 4) * 50 + '%' }}
    />
  )
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api' + path, init)
  } catch (e) {
    if (init?.signal?.aborted) throw e
    throw new Error('Сервер недоступен. Проверьте подключение.')
  }
  const data = await response.json().catch(() => {
    throw new ApiError(response.status, 'Сервер вернул неполный ответ')
  })
  if (!response.ok) throw new ApiError(response.status, data?.error || 'Не удалось выполнить запрос')
  return data as T
}
export function post<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// The catalogue accepts at most 100 exact edition IDs per request. A score
// can occur in multiple cycles or have more than one credited composer.
export async function publicEditions(ids: string[], signal: AbortSignal) {
  const unique = [...new Set(ids)]
  const scores: Score[] = []
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100)
    const { items } = await api<Schema['Catalog']>('/scores?limit=100&ids=' + batch.join(','), { signal })
    scores.push(...items)
  }
  return scores
}
