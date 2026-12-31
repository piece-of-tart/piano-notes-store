import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

const sales = (command: 'pause' | 'resume') => {
  const { STORAGE_BUCKET, DATABASE_URL } = process.env
  if (
    !STORAGE_BUCKET ||
    !/^qa[0-9]+$/.test(STORAGE_BUCKET) ||
    !DATABASE_URL?.endsWith('&search_path=' + STORAGE_BUCKET)
  ) {
    throw new Error('Включать паузу разрешено только в изолированном тесте make e2e')
  }
  const admin =
    process.env.PIANO_ADMIN_BIN || fileURLToPath(new URL('../../.local/bin/admin', import.meta.url))
  execFileSync(admin, ['sales', command], {
    timeout: 5000,
  })
}

test('D2 · остановка новых заказов, обновление статуса и доступ к ранее созданному заказу', async ({
  page,
}) => {
  const credentials = { name: 'Лена', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const user = await page.request.post('/api/register', { data: credentials })
  expect(user.ok()).toBe(true)
  for (const q of ['Сады Киото', 'Северное сияние']) {
    const { items } = await (await page.request.get('/api/scores', { params: { q } })).json()
    const pending = await page.request.post('/api/orders', {
      data: { scoreId: items[0].id, key: randomUUID() },
    })
    expect(pending.ok()).toBe(true)
  }
  try {
    sales('pause')
    await page.goto('/')
    const notice = 'Новые заказы временно недоступны'
    await expect(page.getByRole('status').filter({ hasText: notice })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Лена' })).toBeVisible()
    await page.getByRole('button', { name: 'Лунная дорожка', exact: true }).click()
    const dialog = page.getByRole('dialog')
    const buy = dialog.getByRole('button', { name: 'Купить ноты' })
    await expect(dialog.getByRole('status')).toContainText(notice)
    await expect(buy).toBeDisabled()
    await expect(dialog.getByRole('button', { name: /Слушать/ })).toBeEnabled()
    sales('resume')
    await dialog.getByRole('button', { name: 'Обновить статус' }).click()
    await expect(buy).toBeEnabled()
    await expect(dialog.getByRole('status')).toHaveCount(0)

    // The operator paused sales after the status check but before POST /orders.
    sales('pause')
    const attempt = page.waitForResponse((resp) => resp.url().endsWith('/api/orders'))
    await buy.click()
    expect((await attempt).status()).toBe(503)
    await expect(dialog.getByRole('status')).toContainText(notice)
    await expect(buy).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('status')).toContainText(notice)
    // A new session must be able to find both checkouts without a saved link.
    expect((await page.request.post('/api/logout')).ok()).toBe(true)
    await page.goto('/library')
    await dialog.getByLabel('Электронная почта').fill(credentials.email)
    await dialog.getByLabel('Пароль').fill(credentials.password)
    await dialog.getByRole('button', { name: 'Войти' }).click()
    await page.getByRole('main').getByText('Мои заказы', { exact: true }).click()
    const order = (title: string) => page.getByRole('listitem').filter({ hasText: title })
    const resume = (title: string) => order(title).getByRole('button', { name: 'Продолжить оплату' })
    await expect(resume('Сады Киото')).toBeEnabled()
    await resume('Северное сияние').click()
    await page.getByRole('button', { name: 'Отменить заказ' }).click()
    await expect(page.getByRole('heading', { name: 'Заказ отменён' })).toBeVisible()
    await page.getByRole('button', { name: 'Лена' }).click()
    await dialog.getByText('Мои заказы', { exact: true }).click()
    await expect(order('Северное сияние')).toContainText('Отменён')
    await resume('Сады Киото').click()
    await page.getByRole('button', { name: 'Подтвердить оплату' }).click()
    await page.getByRole('button', { name: 'Открыть библиотеку' }).click()
    await expect(page.getByRole('heading', { name: /Моя библиотека/ })).toBeVisible()
    await expect(page.getByText(notice)).toHaveCount(0)
    await page.getByRole('button', { name: 'Сады Киото', exact: true }).click()
    await expect(dialog.getByRole('button', { name: 'Скачать PDF' })).toBeEnabled()
  } finally {
    sales('resume')
  }
})
