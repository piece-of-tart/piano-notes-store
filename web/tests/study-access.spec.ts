import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'
import { bookmarkKey } from '../src/reader/useBookmark'

const selection = (url: URL) => url.pathname === '/api/scores' && url.searchParams.has('ids')
const active = (page: Page) => page.getByRole('region', { name: 'Разучиваю' }).getByRole('article')
const paid = demoId(1)
const free = demoId(13)
const loop = JSON.stringify({ start: 1000, end: 5000, speed: 0.75 })

async function register(page: Page) {
  const data = { name: 'Мира', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const response = await page.request.post('/api/register', { data })
  expect(response.ok()).toBe(true)
  return (await response.json()).id as string
}

test('Занятия · библиотека владельца, другой покупатель и гость в одном браузере', async ({ page }) => {
  const owner = await register(page)
  const order = await page.request.post('/api/orders', { data: { scoreId: paid, key: randomUUID() } })
  expect(order.ok()).toBe(true)
  const payment = await page.request.post('/api/orders/' + (await order.json()).id + '/simulate', {
    data: { status: 'paid' },
  })
  expect((await payment.json()).status).toBe('paid')
  await page.goto('/library')
  await expect(page.getByRole('button', { name: 'Лунная дорожка', exact: true })).toBeVisible()
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [practiceKey(owner, paid), loop])

  // Simulate an edition leaving the public catalog without unlisting a shared test score.
  await page.route(selection, (route) => route.fulfill({ json: { items: [], total: 0 } }), { times: 1 })
  const library = page.waitForRequest('**/api/library')
  await page.goto('/practice')
  await expect(active(page)).toContainText('Лунная дорожка')
  expect((await library).headers()['x-piano-account']).toBe(owner)
  const full = page.waitForResponse('**/api/media/' + paid + '/full.json')
  await active(page).getByRole('button', { name: 'Продолжить повтор' }).click()
  expect((await full).ok()).toBe(true)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Позиция')).toHaveAttribute('min', '1000')
  await expect(dialog.getByLabel('Скорость')).toHaveValue('0.75')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  expect((await page.request.post('/api/logout')).ok()).toBe(true)
  const other = await register(page)
  // A stale local loop must confer no access. Each profile also has its own note on the same free edition.
  await page.evaluate(
    ({ other, free, paid, loop }) => {
      for (const account of [other, 'guest']) {
        localStorage.setItem('pianoforma.practice.' + account + '.' + paid, loop)
        const note = account === 'guest' ? 'Гостевая заметка' : 'Заметка второго покупателя'
        localStorage.setItem(
          'pianoforma.study.' + account + '.' + free,
          JSON.stringify({ played: false, note }),
        )
      }
    },
    { other, free, paid, loop },
  )
  const forbidden: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/library' || path.endsWith('/full.json') || path.endsWith('/pdf')) forbidden.push(path)
  })
  for (const account of [other, 'guest']) {
    if (account === 'guest') expect((await page.request.post('/api/logout')).ok()).toBe(true)
    const metadata = page.waitForRequest((request) => selection(new URL(request.url())))
    await page.goto('/practice')
    const request = await metadata
    expect(request.headers()['x-piano-account']).toBe(account)
    await expect(active(page)).toHaveCount(1)
    await expect(active(page)).toContainText(
      account === 'guest' ? 'Гостевая заметка' : 'Заметка второго покупателя',
    )
    await expect(page.getByText(/Сейчас недоступно изданий — 1/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Продолжить повтор' })).toHaveCount(0)
    await expect(page.getByText('Лунная дорожка')).toHaveCount(0)
    await page.goto('/?score=' + paid)
    await expect(dialog.getByRole('img', { name: /Фрагмент нот/ })).toBeVisible()
    const preview = page.waitForResponse('**/api/media/' + paid + '/preview.json')
    await dialog.getByRole('button', { name: /Слушать —/ }).click()
    expect((await preview).ok()).toBe(true)
    expect(forbidden).toEqual([])
  }
})

test('Занятия · повтор загрузки сохраняет закладку, повреждённые записи и неизвестное издание изолированы', async ({
  page,
}) => {
  const missing = randomUUID()
  const mark = bookmarkKey('guest', free)
  const stale = practiceKey('guest', missing)
  await page.addInitScript(
    ({ mark, stale, free, loop }) => {
      localStorage.setItem(mark, '2')
      localStorage.setItem(stale, loop)
      localStorage.setItem('pianoforma.study.guest.' + free, '{')
      localStorage.setItem('pianoforma.practice.guest.' + free, 'null')
      localStorage.setItem('pianoforma.practice.guest.bad&id=1', loop)
    },
    { mark, stale, free, loop },
  )
  await page.route(selection, (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.goto('/practice')
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Не удалось проверить доступ к нотам')
  const retry = page.waitForRequest((request) => selection(new URL(request.url())))
  await alert.getByRole('button', { name: 'Повторить' }).click()
  const params = new URL((await retry).url()).searchParams
  expect(params.get('ids')?.split(',').sort()).toEqual([free, missing].sort())
  await expect(alert).toHaveCount(0)
  await expect(active(page)).toHaveCount(1)
  await expect(active(page).getByRole('button', { name: 'К закладке · стр. 2' })).toBeVisible()
  await expect(page.getByText(/Сейчас недоступно изданий — 1/)).toBeVisible()
  expect(await page.evaluate((key) => localStorage.getItem(key), stale)).toBe(loop)
})

test('Занятия · браузер блокирует хранилище, доступ можно проверить повторно', async ({ page }) => {
  await page.addInitScript(() => {
    const storage = window.localStorage
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Storage denied', 'SecurityError')
      },
    })
    window.addEventListener('restore-storage', () =>
      Object.defineProperty(window, 'localStorage', { value: storage }),
    )
  })
  await page.goto('/practice')
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Браузер запретил доступ к сохранённым занятиям')
  await expect(page.getByRole('button', { name: 'Попробовать менуэты' })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('restore-storage')))
  await alert.getByRole('button', { name: 'Повторить' }).click()
  await expect(alert).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Попробовать менуэты' })).toBeVisible()
})
