import { describe, expect, it, vi } from 'vitest'
import { journalRoute, lookupScore, requiresAccount, scoreRoute, staffLink } from './routes'

describe('Навигация', () => {
  it.each(['/studio', '/moderation', '/admin', '/admin/store', '/checkout/order', '/orders'])(
    'требует входа и не открывает карточки по GET на %s',
    (path) => {
      expect(requiresAccount(path)).toBe(true)
      expect(scoreRoute(path)).toBe(false)
    },
  )

  it('разделяет управление магазином и модерацию', () => {
    const user = { id: '42', email: 'user@example.org', name: 'Ирина' }
    expect(staffLink({ ...user, role: 'admin' })?.path).toBe('/admin/store')
    expect(staffLink({ ...user, role: 'moderator' })?.path).toBe('/moderation')
    expect(staffLink({ ...user, role: 'buyer' })).toBeUndefined()
  })

  it('распознаёт только статьи и главную страницу журнала', () => {
    expect(journalRoute('/journal/cover')).toBe(true)
    expect(journalRoute('/journal')).toBe(true)
    expect(journalRoute('/journalist')).toBe(false)
    expect(scoreRoute('/journal/cover')).toBe(true)
  })
})

describe('Прямая ссылка на ноты', () => {
  const score = { id: 'a', state: 'published', price: 0, owned: true, durationMs: 2000 }
  const trial = { source: score.id, durationMs: score.durationMs }

  it('отклоняет чужой идентификатор до запроса', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(lookupScore('../private', '/', 'guest', new AbortController().signal)).rejects.toMatchObject(
      { status: 400 },
    )
    expect(fetch).not.toHaveBeenCalled()
  })

  it('привязывает запрос к сессии и отмене текущего перехода', async () => {
    const fetch = vi.fn(async () => Response.json(score))
    vi.stubGlobal('fetch', fetch)
    const { signal } = new AbortController()
    await expect(lookupScore(score.id, '/', 'buyer', signal, trial)).resolves.toEqual(score)
    expect(fetch).toHaveBeenCalledWith('/api/scores/a', { headers: { 'X-Piano-Account': 'buyer' }, signal })
  })

  it.each([{ price: 100 }, { owned: false }, { state: 'unlisted' }, { durationMs: 2001 }])(
    'не открывает упражнение после изменения %j',
    async (change) => {
      vi.stubGlobal('fetch', async () => Response.json({ ...score, ...change }))
      await expect(
        lookupScore(score.id, '/', 'guest', new AbortController().signal, trial),
      ).rejects.toMatchObject({ status: 404 })
    },
  )

  it('сохраняет доступ к снятому с продажи изданию только вне заявок', async () => {
    const saved = { ...score, state: 'unlisted' }
    vi.stubGlobal('fetch', async () => Response.json(saved))
    const { signal } = new AbortController()
    await expect(lookupScore(score.id, '/requests', 'buyer', signal)).rejects.toMatchObject({ status: 404 })
    await expect(lookupScore(score.id, '/library', 'buyer', signal)).resolves.toEqual(saved)
  })
})
