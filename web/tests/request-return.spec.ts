import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'

const matches = '**/api/requests/matches'
const elise = { title: 'К Элизе, WoO 59', artist: 'Людвиг ван Бетховен', level: 3 }
const moon = { title: 'Лунная дорожка', artist: 'Анна Ветрова', level: 2 }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function register(page: Page) {
  const data = { name: 'Ирина', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const created = await page.request.post('/api/register', { data })
  expect(created.ok()).toBe(true)
  return (await created.json()).id as string
}

async function seed(page: Page, piece = moon) {
  const owner = await register(page)
  const added = await page.request.post('/api/requests', { data: { action: 'add', ...piece } })
  expect(added.ok()).toBe(true)
  return owner
}

test('Возврат к заявке · браузер помнит требуемый уровень, новая заявка не зацикливает историю', async ({
  page,
}) => {
  await seed(page, elise)
  await page.goto('/?arranged=true')
  await page.locator('header .account').click()
  await button(page, 'Мои заявки').click()
  await button(page, 'Проверить все заявки').click()
  await button(page, 'Сверить варианты').click()
  const open = button(page, 'Открыть ноты').first()
  await open.click()
  const dialog = page.getByRole('dialog', { name: elise.title })
  await expect(dialog).toContainText('В заявке — сложный уровень.')
  const refresh = page.waitForResponse(matches)
  await page.goBack()
  await refresh
  await expect(open).toBeFocused()
  await page.goForward()
  await expect(dialog).toContainText('В заявке — сложный уровень.')
  await button(page, 'Хочу другой уровень').click()
  await expect(page).toHaveURL('/requests')
  await expect(page.getByLabel('Название пьесы')).toHaveValue(elise.title)
  await expect(page.getByLabel('Уровень сложности')).toHaveValue('3')
  await expect(page.getByLabel('Название пьесы')).toBeFocused()
  expect(await (await page.request.get('/api/requests')).json()).toHaveLength(1)
  await page.goBack()
  await expect(page).toHaveURL('/?arranged=true')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('Заявка на платную пьесу · после пробы восстанавливаются черновик, строка и фокус', async ({ page }) => {
  await seed(page)
  await page.goto('/requests')
  const title = page.getByLabel('Название пьесы')
  const artist = page.getByLabel('Исполнитель или композитор')
  const level = page.getByLabel('Уровень сложности')
  await title.fill('Незавершённый черновик')
  await artist.fill('Другой исполнитель')
  await level.selectOption('3')
  await button(page, 'Проверить все заявки').click()
  const open = button(page, 'Открыть ноты')
  await open.click()
  await page.getByRole('button', { name: /Попробовать приём бесплатно/ }).click()
  await expect(page.getByRole('region', { name: /Проба за инструментом/ })).toBeVisible()
  await button(page, 'К пьесе «' + moon.title + '»').click()
  await expect(page).toHaveURL('/requests?score=' + demoId(1))
  const paid = page.getByRole('dialog', { name: moon.title })
  await expect(paid.getByRole('button', { name: 'Купить ноты' })).toBeVisible()
  const refreshed = page.waitForResponse(matches)
  await page.keyboard.press('Escape')
  await refreshed
  await expect(page).toHaveURL('/requests')
  await expect(open).toBeFocused()
  await expect(open).toBeInViewport()
  await expect(title).toHaveValue('Незавершённый черновик')
  await expect(artist).toHaveValue('Другой исполнитель')
  await expect(level).toHaveValue('3')
  expect(await (await page.request.get('/api/orders')).json()).toEqual([])
})

test('Новая заявка отменяет проверку, запоздалый результат не заменяет свежий список', async ({ page }) => {
  const owner = await seed(page)
  const snapshot = await page.request.get('/api/requests/matches', {
    headers: { 'X-Piano-Account': owner },
  })
  expect(snapshot.ok()).toBe(true)
  expect(await snapshot.json()).toHaveLength(1)
  await page.goto('/requests')
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    matches,
    async (route) => {
      await hold
      await route.fulfill({ response: snapshot })
    },
    { times: 1 },
  )
  const started = page.waitForRequest(matches)
  await button(page, 'Проверить все заявки').click()
  const pending = await started
  await page.getByLabel('Название пьесы').fill(elise.title)
  await page.getByLabel('Исполнитель или композитор').fill(elise.artist)
  await page.getByLabel('Уровень сложности').selectOption('3')
  await Promise.all([
    page.waitForEvent('requestfailed', { predicate: (r) => r === pending, timeout: 5000 }),
    button(page, 'Отправить заявку').click().finally(release),
  ])
  const rows = page.getByRole('list', { name: 'Мои заявки' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText(elise.title)
  await expect(button(page, 'Открыть ноты')).toHaveCount(0)
  await button(page, 'Проверить все заявки').click()
  await expect(rows.first().getByRole('button', { name: 'Сверить варианты' })).toBeVisible()
  await expect(rows.last().getByRole('button', { name: 'Открыть ноты' })).toBeVisible()
})

test('Смена пользователя между проверкой и карточкой скрывает личный список и черновик', async ({ page }) => {
  const owner = await seed(page)
  await page.goto('/requests')
  await page.getByLabel('Название пьесы').fill('Личный черновик')
  await button(page, 'Проверить все заявки').click()
  const open = button(page, 'Открыть ноты')
  await expect(open).toBeVisible()
  expect((await page.request.post('/api/logout', { data: {} })).ok()).toBe(true)
  const other = await register(page)
  expect(other).not.toBe(owner)
  const response = page.waitForResponse('**/api/scores/' + demoId(1))
  await open.click()
  const stale = await response
  expect(stale.request().headers()['x-piano-account']).toBe(owner)
  expect(stale.status()).toBe(409)
  await expect(page.getByRole('alert')).toContainText('Аккаунт изменился')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Мои заявки' })).toHaveCount(0)
  await expect(page.getByLabel('Название пьесы')).toHaveCount(0)
  expect(await (await page.request.get('/api/requests')).json()).toEqual([])
})
