import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, post } from './api'

describe('API requests', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sends the expected editor account for writes and lets fetch set the multipart boundary', async () => {
    const request = vi.fn(async () => Response.json({}))
    vi.stubGlobal('fetch', request)
    const form = new FormData()
    form.set('name', 'Illustration')
    const headers = { 'X-Piano-Account': 'editor' }
    await post('/assets', form, 'editor')
    expect(request).toHaveBeenLastCalledWith('/api/assets', { method: 'POST', headers, body: form })
    await post('/assets/1/edit', { name: 'New' }, 'editor')
    expect(request).toHaveBeenLastCalledWith('/api/assets/1/edit', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{"name":"New"}',
    })
    await post('/assets/1/delete', undefined, 'editor')
    expect(request).toHaveBeenLastCalledWith('/api/assets/1/delete', {
      method: 'POST',
      headers,
      body: undefined,
    })
  })

  it('keeps the HTTP status when an error response is not JSON', async () => {
    vi.stubGlobal('fetch', async () => new Response('Bad Gateway', { status: 502 }))
    await expect(post('/editorial', {})).rejects.toMatchObject({
      constructor: ApiError,
      status: 502,
    })
  })
})
