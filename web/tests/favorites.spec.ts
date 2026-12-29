import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

async function login(page: Page, email: string) {
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Электронная почта').fill(email)
  await modal.getByLabel('Пароль').fill('piano-demo')
  await modal.getByRole('button', { name: 'Войти', exact: true }).click()
  await expect(modal).toHaveCount(0)
}

test('Избранное · перенос гостевых нот и старого списка, второе устройство, изоляция аккаунтов', async ({
  page,
  browser,
  baseURL,
}) => {
  const credentials = { name: 'Ася', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const register = await page.request.post('/api/register', { data: credentials })
  expect(register.ok()).toBe(true)
  const { id } = await register.json()
  const { items } = await (await page.request.get('/api/scores', { params: { q: 'Сады Киото' } })).json()
  const legacyKey = 'pianoforma.saved.' + id
  expect((await page.request.post('/api/logout')).ok()).toBe(true)
  await page.goto('/')
  await page.evaluate(
    ([key, score]) => localStorage.setItem(key, JSON.stringify([score])),
    [legacyKey, items[0].id],
  )
  await page.getByRole('button', { name: 'В избранное — Лунная дорожка', exact: true }).click()
  await login(page, credentials.email)
  await expect(
    page.getByRole('button', { name: 'Убрать из избранного — Лунная дорожка', exact: true }),
  ).toBeEnabled()
  await expect(
    page.getByRole('button', { name: 'Убрать из избранного — Сады Киото', exact: true }),
  ).toBeEnabled()
  expect(
    await page.evaluate(
      (key) => [localStorage.getItem('pianoforma.saved.guest'), localStorage.getItem(key)],
      legacyKey,
    ),
  ).toEqual([null, null])
  const device = await browser.newPage({ baseURL })
  try {
    expect((await device.request.post('/api/login', { data: credentials })).ok()).toBe(true)
    const details: string[] = []
    device.on('request', (req) => {
      if (req.url().includes('/api/scores/')) details.push(req.url())
    })
    await device.goto('/favorites')
    await expect(device.getByRole('article')).toHaveCount(2)
    expect(details).toEqual([])
    await device.getByRole('button', { name: 'Убрать из избранного — Сады Киото', exact: true }).click()
    await expect(device.getByRole('article')).toHaveCount(1)
    await page.getByRole('navigation').getByText('Избранное').click()
    await expect(page.getByRole('article')).toHaveCount(1)
    await expect(page.getByRole('article')).toContainText('Лунная дорожка')
    await page.reload()
    await expect(page.getByRole('article')).toHaveCount(1)
  } finally {
    await device.close()
  }
  await page.getByRole('button', { name: 'Ася' }).click()
  await page.getByRole('button', { name: 'Выйти' }).click()
  await page.getByRole('navigation').getByText('Избранное').click()
  await expect(page.getByText('Сохраните любимые ноты')).toBeVisible()
  expect(
    (
      await page.request.post('/api/register', {
        data: { ...credentials, email: randomUUID() + '@piano.test' },
      })
    ).ok(),
  ).toBe(true)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Ася' })).toBeVisible()
  await expect(page.getByText('Сохраните любимые ноты')).toBeVisible()
})

test('Избранное · ошибка переноса не теряет гостевой список, повтор не создаёт дубликатов', async ({
  page,
}) => {
  const credentials = { name: 'Мира', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const { id } = await (await page.request.post('/api/register', { data: credentials })).json()
  await page.request.post('/api/logout')
  await page.goto('/')
  await page.getByRole('button', { name: 'В избранное — Лунная дорожка', exact: true }).click()
  await page.route(
    '**/api/favorites',
    async (route) => {
      // Simulate a lost response after the import committed.
      await route.fetch()
      await route.abort()
    },
    { times: 1 },
  )
  await login(page, credentials.email)
  await expect(page.getByText('Не удалось синхронизировать избранное.')).toBeVisible()
  expect(await page.evaluate((key) => localStorage.getItem(key), 'pianoforma.saved.' + id)).toBeTruthy()
  await page.getByRole('button', { name: 'Повторить', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Убрать из избранного — Лунная дорожка', exact: true }),
  ).toBeEnabled()
  expect(await page.evaluate((key) => localStorage.getItem(key), 'pianoforma.saved.' + id)).toBeNull()
  await page.goto('/favorites')
  await expect(page.getByRole('article')).toHaveCount(1)
})

test('Гостевое избранное · недоступные издания убираются по выбору пользователя', async ({ page }) => {
  const id = '10000000-0000-4000-8000-000000000001'
  const key = 'pianoforma.saved.guest'
  await page.goto('/')
  await page.evaluate(
    ([key, id]) => localStorage.setItem(key, JSON.stringify([id, 'retired', id])),
    [key, id],
  )
  await page.goto('/favorites')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByText('Недоступных изданий в избранном — 1')).toBeVisible()
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toContain('retired')
  await page.getByText('Убрать недоступные').click()
  await expect(page.getByText('Убрать недоступные')).toHaveCount(0)
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toEqual(JSON.stringify([id]))
  await expect(page.getByRole('article')).toContainText('Лунная дорожка')
})

test('Смена пользователя в другой вкладке сбрасывает приватный список и плеер', async ({ page }) => {
  const credentials = { name: 'Мира', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data: credentials })).ok()).toBe(true)
  await page.goto('/')
  await page.getByRole('button', { name: 'В избранное — Лунная дорожка', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Убрать из избранного — Лунная дорожка', exact: true }),
  ).toBeEnabled()
  await page.getByRole('navigation').getByText('Избранное').click()
  await page
    .getByRole('article')
    .getByLabel(/Слушать/)
    .click()
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toBeVisible()
  expect((await page.request.post('/api/logout')).ok()).toBe(true)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(0)
  await page.getByRole('navigation').getByText('Избранное').click()
  await expect(page.getByText('Сохраните любимые ноты')).toBeVisible()
})
