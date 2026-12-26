import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import type { Order } from '../src/shared'
import { operator, signInAdmin } from '../test-support/management'

async function fits(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('Магазин · переход из аккаунта, пауза продаж, актуальность статуса и журнал', async ({ page }) => {
  const user = await signInAdmin(page)
  await page.goto('/')
  await page.getByRole('button', { name: user.name }).click()
  await page.getByRole('button', { name: 'Управление магазином' }).click()
  await expect(page).toHaveURL(/\/admin\/store$/)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const status = async () => (await page.request.get('/api/sales-status')).json()
  try {
    await button('Приостановить продажи').click()
    await button('Отмена').click()
    expect(await status()).toMatchObject({ paused: false })
    await button('Приостановить продажи').click()
    operator('sales', 'pause')
    await button('Подтвердить паузу').click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Состояние изменилось')
    await button('Обновить статус').click()
    await button('Снять паузу').click()
    await button('Подтвердить возобновление').click()
    await button('Приостановить продажи').click()
    await button('Подтвердить паузу').click()
    await expect(page.getByText('Продажи приостановлены', { exact: true })).toBeVisible()
    expect(await status()).toMatchObject({ paused: true })
    await button('Снять паузу').click()
    await button('Подтвердить возобновление').click()
    await expect(page.getByText('Продажи открыты', { exact: true })).toBeVisible()
    expect(await status()).toMatchObject({ paused: false })
    await button('Журнал действий').click()
    const first = page.getByRole('main').getByRole('listitem').first()
    await expect(first).toContainText(user.email)
    await expect(first).toContainText('Возобновление продаж')
    await fits(page)
  } finally {
    operator('sales', 'resume')
  }
})

test('Магазин · выручка по дням и независимая сверка CSV', async ({ page, request }) => {
  await signInAdmin(page)
  const data = { name: 'Елена', email: randomUUID() + '@piano.test', password: randomUUID() }
  expect((await request.post('/api/register', { data })).ok()).toBe(true)
  const sale = await request.post('/api/orders', { data: { scoreId: demoId(1), key: randomUUID() } })
  expect(sale.ok()).toBe(true)
  const order: Order = await sale.json()
  expect(
    (await request.post('/api/orders/' + order.id + '/simulate', { data: { status: 'paid' } })).ok(),
  ).toBe(true)
  await page.goto('/admin')
  await page.getByRole('button', { name: '7 дней' }).click()
  await expect(page.getByRole('heading', { name: 'Выручка по дням' })).toBeVisible()
  await page.getByText('Показать данные по дням').click()
  await expect(page.getByRole('table', { name: 'Поступления по дням' }).locator('tbody tr')).toHaveCount(7)
  await fits(page)
  await page.getByRole('button', { name: 'Сверка', exact: true }).click()
  const csv = async (content: string) => {
    await page
      .getByLabel('Реестр CSV')
      .setInputFiles({ name: 'payments.csv', mimeType: 'text/csv', buffer: Buffer.from(content) })
    await page.getByRole('button', { name: 'Сверить платежи' }).click()
  }
  const header = 'order_id,amount,currency\n'
  await csv('wrong,fields')
  await expect(page.getByRole('alert')).toContainText('order_id,amount,currency')
  await csv(header + order.id + ',0,RUB')
  const mismatch = page
    .getByRole('table', { name: 'Расхождения' })
    .locator('tr')
    .filter({ hasText: order.id })
  await expect(mismatch).toContainText('Сумма отличается')
  await fits(page)
  await page.getByLabel('С даты (UTC)').fill('2001-02-01')
  await expect(mismatch).toHaveCount(0)
  await page.getByLabel('По дату (UTC)').fill('2001-02-01')
  await csv(header)
  await expect(page.getByText('Оплат и строк в реестре нет')).toBeVisible()
  expect(await (await request.get('/api/orders/' + order.id)).json()).toMatchObject({ status: 'paid' })
})
