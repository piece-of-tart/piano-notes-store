import { afterEach, expect, it, vi } from 'vitest'
import { demoId } from './collections'
import { publicEditions } from './shared'

afterEach(() => vi.unstubAllGlobals())

it('resolves overlapping collections in batches of at most 100 unique edition IDs', async () => {
  const ids = Array.from({ length: 201 }, (_, i) => demoId(i + 1))
  const { signal } = new AbortController()
  const batches: string[][] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    expect(init.signal).toBe(signal)
    const url = new URL(path, 'https://example.test')
    expect(url.pathname).toBe('/api/scores')
    expect(url.searchParams.get('limit')).toBe('100')
    const batch = url.searchParams.get('ids')!.split(',')
    batches.push(batch)
    return Response.json({ items: batch.map((id) => ({ id })) })
  })
  const scores = await publicEditions([...ids, ids[1], ids[100]], signal)
  expect(batches.map((batch) => batch.length)).toEqual([100, 100, 1])
  expect(scores.map((s) => s.id)).toEqual(ids)
})

it('stops between batches when the account changes', async () => {
  const controller = new AbortController()
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    expect(init.headers).toEqual({ 'X-Piano-Account': 'account' })
    expect(new URL(path, 'https://example.test').searchParams.get('sort')).toBe('selection')
    controller.abort()
    return Response.json({ items: [] })
  })
  vi.stubGlobal('fetch', fetch)
  const ids = Array.from({ length: 101 }, (_, i) => demoId(i + 1))
  await expect(
    publicEditions(ids, controller.signal, { account: 'account', sort: 'selection' }),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch).toHaveBeenCalledTimes(1)
})
