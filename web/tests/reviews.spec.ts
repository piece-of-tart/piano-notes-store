import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { cleanupOptions, test } from './cleanup'

test('Оценки · покупка, публикация, просмотр без аккаунта, изменение и удаление', async ({
  page,
  browser,
  baseURL,
  onFailure,
}) => {
  const title = 'Тихая гавань'
  const credentials = { name: 'Ирина', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data: credentials })).ok()).toBe(true)
  const {
    items: [edition],
  } = await (await page.request.get('/api/scores', { params: { q: title } })).json()
  const path = '/api/scores/' + edition.id + '/reviews'
  const order = await (
    await page.request.post('/api/orders', { data: { scoreId: edition.id, key: randomUUID() } })
  ).json()
  expect(
    (await page.request.post('/api/orders/' + order.id + '/simulate', { data: { status: 'paid' } })).ok(),
  ).toBe(true)
  await page.goto('/library')
  await page.getByRole('button', { name: title, exact: true }).click()
  const ratings = page.getByRole('region', { name: 'Оценки покупателей' })
  await ratings.getByRole('button', { name: 'Оценить издание' }).click()
  const save = ratings.getByRole('button', { name: 'Сохранить оценку' })
  await expect(save).toBeDisabled()
  await ratings.getByRole('radio', { name: '4 из 5' }).check()
  await expect(save).toBeDisabled()
  await ratings.getByRole('radio', { name: 'Как указано' }).check()
  onFailure(credentials, async (request) => {
    // Removal is idempotent and only affects this newly registered buyer.
    await request.post(path, { ...cleanupOptions, data: { action: 'remove' } })
  })
  await save.click()
  await expect(ratings).toContainText('Оценка сохранена')
  await expect(ratings).toContainText('Ваша оценка — 4 из 5 · Как указано')

  const guest = await browser.newPage({ baseURL })
  try {
    await guest.goto('/')
    await guest.getByRole('article').getByRole('button', { name: title, exact: true }).click()
    const summary = guest.getByRole('region', { name: 'Оценки покупателей' })
    await summary.getByRole('button', { name: /Сложность совпала у 1 из 1/ }).click()
    await expect(summary.getByText('Как указано')).toBeVisible()
    await expect(summary.getByText('Ваша оценка', { exact: false })).toHaveCount(0)
    await expect(summary.getByRole('button', { name: /Оценить|Изменить/ })).toHaveCount(0)
  } finally {
    await guest.close()
  }

  const edit = ratings.getByRole('button', { name: 'Изменить оценку' })
  await edit.click()
  await expect(ratings.getByRole('radio', { name: '4 из 5' })).toBeChecked()
  await ratings.getByRole('radio', { name: '5 из 5' }).check()
  await ratings.getByRole('radio', { name: 'Труднее' }).check()
  await save.click()
  await expect(ratings).toContainText('Ваша оценка — 5 из 5 · Труднее')
  await expect(ratings).toContainText('Сложность совпала у 0 из 1')
  await edit.click()
  await ratings.getByRole('button', { name: 'Удалить оценку' }).click()
  await ratings.getByRole('button', { name: 'Да, удалить' }).click()
  await expect(ratings).toContainText('Оценка удалена')
  await expect(ratings.getByRole('button', { name: 'Оценить издание' })).toBeVisible()
  expect(await (await page.request.get(path)).json()).toMatchObject({ count: 0, mine: null })
})
