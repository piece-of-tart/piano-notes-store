import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import type { Order, Schema, User } from '../src/shared'
import { signInAdmin } from '../test-support/management'

// The request fixture has a cookie jar separate from the operator's browser.
async function registerBuyer(request: APIRequestContext) {
  const data = { name: 'Ирина', email: randomUUID() + '@piano.test', password: randomUUID() }
  const response = await request.post('/api/register', { data })
  expect(response.ok()).toBe(true)
  const user: User = await response.json()
  return { user, data }
}

async function open(page: Page, section: 'Пользователи' | 'Заказы') {
  await page.goto('/admin/store')
  await page
    .getByRole('navigation', { name: 'Управление магазином' })
    .getByRole('button', { name: section, exact: true })
    .click()
  return page.getByRole('region', { name: section, exact: true })
}

async function fits(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('Магазин · защищённые аккаунты, блокировка входа и конфликт одновременных правок', async ({
  page,
  request,
}) => {
  const admin = await signInAdmin(page)
  const { user, data } = await registerBuyer(request)
  const users = await open(page, 'Пользователи')
  const search = users.getByLabel('Поиск пользователей')
  const filter = users.getByLabel('Фильтр по роли')
  const row = users.locator('tbody tr')
  const edit = row.getByRole('button', { name: 'Изменить доступ' })
  const dialog = page.getByRole('dialog', { name: 'Изменить доступ' })
  const check = dialog.getByRole('button', { name: 'Проверить изменения' })
  const confirm = dialog.getByRole('button', { name: 'Подтвердить изменения' })

  await search.fill(admin.email)
  await expect(row).toContainText('Ваш аккаунт')
  await expect(edit).toHaveCount(0)
  await search.fill('moderator@piano.test')
  await expect(row).toContainText('Демо-аккаунт')
  await expect(edit).toHaveCount(0)
  await filter.selectOption('buyer')
  await expect(users.getByText('Ничего не найдено.')).toBeVisible()
  await search.fill(user.email)
  await expect(row).toContainText(user.email)
  await fits(page)
  await edit.click()
  await expect(check).toBeDisabled()
  await dialog.getByLabel('Роль', { exact: true }).selectOption('seller')
  await dialog.getByLabel('Заблокировать вход').check()
  await check.click()
  await expect(dialog).toContainText('Покупатель → Продавец')
  await expect(dialog).toContainText('Все текущие сеансы пользователя завершатся')
  await confirm.click()
  await expect(users.getByText(/Доступ обновлён/)).toBeVisible()
  await expect(users.getByText('Ничего не найдено.')).toBeVisible()
  expect(await (await request.get('/api/me')).json()).toBeNull()
  expect((await request.post('/api/login', { data })).status()).toBe(401)

  await filter.selectOption('')
  await expect(row).toContainText('Продавец')
  await expect(row).toContainText('Вход заблокирован')
  await edit.click()
  await dialog.getByLabel('Заблокировать вход').uncheck()
  await check.click()
  // Another tab changes the role while the confirmation is open.
  const changed = await page.request.post('/api/admin/users/' + user.id, {
    headers: { 'X-Piano-Account': admin.id },
    data: {
      previousRole: 'seller',
      previousDisabled: true,
      role: 'buyer',
      disabled: true,
    } satisfies Schema['AdminAccessChange'],
  })
  expect(changed.ok()).toBe(true)
  await confirm.click()
  await expect(users.getByRole('alert')).toContainText('Права пользователя уже изменились')
  await expect(row).toContainText('Покупатель')
  await expect(row).toContainText('Вход заблокирован')

  await edit.click()
  await dialog.getByLabel('Заблокировать вход').uncheck()
  await check.click()
  await confirm.click()
  await expect(row).toContainText('Вход разрешён')
  const login = await request.post('/api/login', { data })
  expect(login.ok()).toBe(true)
  expect(await login.json()).toMatchObject({ id: user.id, role: 'buyer' })
})

async function checkout(request: APIRequestContext, number: number): Promise<Order> {
  const response = await request.post('/api/orders', { data: { scoreId: demoId(number), key: randomUUID() } })
  expect(response.ok()).toBe(true)
  return response.json()
}

test('Магазин · период UTC, отмена заказа и оплата до подтверждения отмены', async ({ page, request }) => {
  const admin = await signInAdmin(page)
  const { user } = await registerBuyer(request)
  const order = await checkout(request, 1)
  const orders = await open(page, 'Заказы')
  const search = orders.getByLabel('Поиск заказов')
  const filter = orders.getByLabel('Фильтр по статусу')
  const row = orders.locator('tbody tr')
  const cancel = row.getByRole('button', { name: 'Отменить заказ' })
  const dialog = page.getByRole('dialog', { name: 'Отменить заказ' })
  const confirm = dialog.getByRole('button', { name: 'Подтвердить отмену' })
  const reason = dialog.getByLabel('Причина отмены')
  await search.fill(user.email)
  await filter.selectOption('pending')
  await expect(row).toContainText(order.id)
  const date = order.createdAt.slice(0, 10)
  await orders.getByLabel('С даты (UTC)').fill(date)
  await expect(orders.getByRole('alert')).toContainText('Укажите обе даты')
  await orders.getByLabel('По дату (UTC)').fill(date)
  await expect(row).toContainText(order.id)
  await fits(page)
  await cancel.click()
  await reason.fill('   ')
  await expect(confirm).toBeDisabled()
  await reason.fill('  По просьбе покупателя  ')
  const change = page.waitForRequest('**/api/admin/orders/' + order.id + '/cancel')
  await confirm.click()
  const sent = await change
  expect(sent.headers()['x-piano-account']).toBe(admin.id)
  expect(sent.postDataJSON()).toEqual({ reason: 'По просьбе покупателя' })
  await expect(orders.getByText('Заказ ' + order.id + ' отменён.')).toBeVisible()
  await expect(orders.getByText('Ничего не найдено.')).toBeVisible()
  await filter.selectOption('cancelled')
  await expect(row).toContainText(order.id)
  await expect(cancel).toHaveCount(0)
  expect(await (await request.get('/api/orders/' + order.id)).json()).toMatchObject({ status: 'cancelled' })

  const next = await checkout(request, 2)
  await orders.getByRole('button', { name: 'Сбросить фильтры' }).click()
  await search.fill(next.id)
  await expect(row).toContainText(next.id)
  await cancel.click()
  await reason.fill('Неактуальная заявка')
  const payment = await request.post('/api/orders/' + next.id + '/simulate', { data: { status: 'paid' } })
  expect(payment.ok()).toBe(true)
  await confirm.click()
  await expect(orders.getByRole('alert')).toContainText('Статус заказа уже изменился')
  await expect(row).toContainText('Оплачен')
  await expect(cancel).toHaveCount(0)
  expect(await (await request.get('/api/orders/' + next.id)).json()).toMatchObject({ status: 'paid' })
})
