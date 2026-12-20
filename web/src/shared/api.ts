import type { Score, Schema } from './types'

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
export function post<T>(path: string, body: unknown, account?: string): Promise<T> {
  const headers: Record<string, string> = {}
  if (account) headers['X-Piano-Account'] = account
  if (body === undefined || body instanceof FormData) {
    return api<T>(path, { method: 'POST', headers, body })
  }
  return api<T>(path, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// The catalogue accepts at most 100 exact edition IDs per request. A score
// can occur in multiple cycles or have more than one credited composer.
export async function publicEditions(
  ids: string[],
  signal: AbortSignal,
  options: { account?: string; sort?: 'selection' } = {},
) {
  const unique = [...new Set(ids)]
  const scores: Score[] = []
  const headers = options.account ? { 'X-Piano-Account': options.account } : undefined
  for (let i = 0; i < unique.length; i += 100) {
    signal.throwIfAborted()
    const batch = unique.slice(i, i + 100)
    const params = new URLSearchParams({ limit: '100', ids: batch.join(',') })
    if (options.sort) params.set('sort', options.sort)
    const { items } = await api<Schema['Catalog']>('/scores?' + params, { signal, headers })
    scores.push(...items)
  }
  return scores
}
