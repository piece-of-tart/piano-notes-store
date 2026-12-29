import { expect, it, vi } from 'vitest'
import { demoId } from './collections'
import { publicEditions } from './shared'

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
  try {
    const scores = await publicEditions([...ids, ids[1], ids[100]], signal)
    expect(batches.map((batch) => batch.length)).toEqual([100, 100, 1])
    expect(scores.map((s) => s.id)).toEqual(ids)
  } finally {
    vi.unstubAllGlobals()
  }
})
