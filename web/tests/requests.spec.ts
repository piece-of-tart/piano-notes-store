import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import { demoId } from '../src/collections'

test('Заявка на отсутствующую пьесу · вход, свой список, голоса модератора, отзыв без оплаты', async ({
  page,
  browser,
  baseURL,
}) => {
  const title = 'Неизданный этюд ' + randomUUID().slice(0, 8)
  const artist = 'Вера Демо'
  await page.goto('/?level=2')
  await page.getByRole('searchbox').fill(title)
  await page.getByRole('button', { name: 'Предложить пьесу' }).click()
  const dialog = page.getByRole('dialog', { name: 'Аккаунт' })
  await expect(dialog).toContainText('предложить пьесу')
  await dialog.getByText('Создать аккаунт').click()
  await dialog.getByLabel('Имя').fill('Лена')
  await dialog.getByLabel('Электронная почта').fill(randomUUID() + '@piano.test')
  await dialog.getByLabel('Пароль').fill('piano-demo')
  await dialog.getByText('Зарегистрироваться').click()
  await expect(page).toHaveURL(/\/requests$/)
  const form = page.getByRole('form', { name: 'Предложить пьесу' })
  await expect(form.getByLabel('Название пьесы')).toHaveValue(title)
  await expect(form.getByLabel('Уровень сложности')).toHaveValue('2')
  await form.getByLabel('Исполнитель или композитор').fill(artist)
  await form.getByRole('button', { name: 'Отправить заявку' }).click()
  const mine = page.getByRole('list', { name: 'Мои заявки' })
  await expect(mine).toContainText(artist)
  await page.reload()
  await expect(mine).toContainText(title)
  expect(await (await page.request.get('/api/orders')).json()).toEqual([])
  expect((await page.request.get('/api/requests/summary')).status()).toBe(403)
  const moderator = await browser.newPage({ baseURL, viewport: page.viewportSize() })
  try {
    await moderator.goto('/moderation')
    const modal = moderator.getByRole('dialog', { name: 'Аккаунт' })
    await modal.getByLabel('Электронная почта').fill('moderator@piano.test')
    await modal.getByLabel('Пароль').fill('piano-demo')
    await modal.getByRole('button', { name: 'Войти' }).click()
    await moderator.getByRole('button', { name: 'Заявки', exact: true }).click()
    const requests = moderator.getByRole('list', { name: 'Запросы на пьесы' })
    const row = requests.getByRole('listitem').filter({ hasText: title })
    await expect(row).toContainText(artist)
    await expect(row).toContainText('1 голос')
    await expect(row).toContainText('Средний')
    await expect(row).not.toContainText('Лена')
    await mine.getByRole('button', { name: 'Удалить заявку «' + title + '»', exact: true }).click()
    await mine.getByRole('button', { name: 'Удалить', exact: true }).click()
    await expect(page.getByText('Пока нет заявок')).toBeVisible()
    const result = moderator.waitForResponse('**/api/requests/summary')
    await moderator.getByRole('button', { name: 'Обновить список' }).click()
    // The other browser project may have its own buyers in this schema.
    const remaining = await (await result).json()
    expect(remaining).not.toContainEqual(expect.objectContaining({ title, artist }))
    await expect(row).toHaveCount(0)
    for (const current of [page, moderator]) {
      expect(await current.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  } finally {
    await moderator.close()
  }
})

test('Заявка из карточки · композитор, пьеса и недостающий уровень, без автоотправки', async ({ page }) => {
  const data = { name: 'Миша', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data })).ok()).toBe(true)
  await page.goto('/?score=' + demoId(13))
  await page.getByRole('button', { name: 'Хочу другой уровень' }).click()
  await expect(page.getByLabel('Уровень сложности')).toHaveValue('3')
  await expect(page.getByLabel('Название пьесы')).toHaveValue('К Элизе, WoO 59')
  await expect(page.getByLabel('Исполнитель или композитор')).toHaveValue('Людвиг ван Бетховен')
  expect(await (await page.request.get('/api/requests')).json()).toEqual([])
  await page.goto('/?score=' + demoId(18))
  await expect(page.getByRole('dialog', { name: 'В пещере горного короля' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Хочу другой уровень' })).toHaveCount(0)
})

const elise = 'К Элизе, WoO 59'
const beethoven = 'Людвиг ван Бетховен'
const matchAPI = '**/api/requests/matches'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function buyer(page: Page) {
  const data = { name: 'Лена', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const created = await page.request.post('/api/register', { data })
  expect(created.ok()).toBe(true)
  return (await created.json()).id as string
}
async function add(page: Page, title: string, artist: string, level: number) {
  const response = await page.request.post('/api/requests', { data: { action: 'add', title, artist, level } })
  expect(response.ok()).toBe(true)
  return (await response.json())[0].id as string
}
const mine = async (page: Page) => (await page.request.get('/api/requests')).json()

test('Одна приватная проверка · 20 заявок, фрагмент, возврат к черновику и подтверждение', async ({
  page,
}) => {
  const id = await buyer(page)
  for (let i = 1; i <= 18; i++) await add(page, 'Пожелание ' + i, 'Имя автора', 1)
  await add(page, 'Лунная дорожка', 'Анна Ветрова', 2)
  const checks: string[] = []
  const searches: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname === '/api/scores') searches.push(req.url())
    if (url.pathname === '/api/requests/matches') {
      expect(req.method()).toBe('GET')
      expect(req.headers()['x-piano-account']).toBe(id)
      checks.push(url.search)
    }
  })
  await page.goto('/requests')
  const form = page.getByRole('form', { name: 'Предложить пьесу' })
  const title = form.getByLabel('Название пьесы')
  await title.fill(elise)
  await form.getByLabel('Исполнитель или композитор').fill('людвиг   ван Бетховен')
  await form.getByLabel('Уровень сложности').selectOption('1')
  const send = button(page, 'Отправить заявку')
  await send.click()
  const list = page.getByRole('list', { name: 'Мои заявки' })
  const row = list.getByRole('listitem').filter({ hasText: elise })
  await expect(row).toBeVisible()
  await expect(send).toBeDisabled()
  const before = await mine(page)
  expect(before).toHaveLength(20)
  expect(checks).toEqual([])
  await button(page, 'Проверить все заявки').click()
  await expect(row).toContainText('Нашёлся только фрагмент')
  await expect(row).toContainText('Учебный фрагмент')
  await expect(list.getByRole('listitem').filter({ hasText: 'Лунная дорожка' })).toContainText(
    'Есть в каталоге',
  )
  await expect(list.getByText('Точных совпадений нет', { exact: true })).toHaveCount(18)
  expect(checks).toEqual([''])
  expect(searches).toEqual([])
  const open = row.getByRole('button', { name: 'Открыть ноты' })
  await open.click()
  await expect(page).toHaveURL('/requests?score=' + demoId(101))
  const dialog = page.getByRole('dialog', { name: elise })
  await expect(dialog.getByRole('button', { name: 'Начальный', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await dialog.getByRole('button', { name: 'Средний', exact: true }).click()
  await expect(dialog).toContainText('В заявке — начальный уровень. Сейчас открыт средний.')
  const refresh = page.waitForResponse(matchAPI)
  await page.goBack()
  await refresh
  await expect(open).toBeFocused()
  await expect(open).toBeInViewport()
  expect(await mine(page)).toEqual(before)
  expect(checks).toHaveLength(2)
  const done = row.getByRole('button', { name: 'Подходит, убрать заявку' })
  await done.click()
  await expect(row).toContainText('голос за пьесу будет снят')
  await row.getByRole('button', { name: 'Отмена', exact: true }).click()
  expect(await mine(page)).toEqual(before)
  await done.click()
  await row.getByRole('button', { name: 'Удалить', exact: true }).click()
  await expect(row).toHaveCount(0)
  await expect(send).toBeEnabled()
  expect(await mine(page)).toEqual(before.slice(1))
  expect(await (await page.request.get('/api/orders')).json()).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('Проверка после сбоя · другой автор и уровень, не перезаписываем начатую заявку', async ({ page }) => {
  await buyer(page)
  await add(page, elise, beethoven, 3)
  await add(page, elise, 'Другой автор', 1)
  await add(page, 'Für Elise', beethoven, 1)
  await page.goto('/requests')
  const rows = page.getByRole('list', { name: 'Мои заявки' }).getByRole('listitem')
  await page.route(matchAPI, (r) => r.fulfill({ status: 503, json: { error: 'Ошибка' } }), { times: 1 })
  await button(page, 'Проверить все заявки').click()
  await expect(page.getByRole('alert')).toContainText('Не удалось проверить каталог')
  await expect(rows).toHaveCount(3)
  await expect(page.getByText('Точных совпадений нет')).toHaveCount(0)
  await button(page, 'Проверить ещё раз').click()
  await expect(rows.first()).toContainText('Точных совпадений нет')
  await expect(button(page, 'Сверить варианты')).toHaveCount(2)
  await expect(button(page, 'Открыть ноты')).toHaveCount(0)
  const title = page.getByLabel('Название пьесы')
  await title.fill('Мой черновик')
  await rows.last().getByRole('button', { name: 'Сверить варианты' }).click()
  const editions = rows.last().getByRole('group', { name: 'Варианты изданий' })
  await expect(editions).toContainText(beethoven)
  await expect(editions).toContainText('Учебный фрагмент')
  const first = editions.getByRole('button', { name: 'Открыть ноты' }).first()
  await first.click()
  await expect(page.getByRole('dialog')).toContainText('В заявке — сложный уровень.')
  let refresh = page.waitForResponse(matchAPI)
  await page.keyboard.press('Escape')
  await refresh
  await expect(first).toBeFocused()
  await expect(title).toHaveValue('Мой черновик')
  await first.click()
  refresh = page.waitForResponse(matchAPI)
  await button(page, 'Хочу другой уровень').click()
  await refresh
  await expect(title).toHaveValue('Мой черновик')
  await button(page, 'Заполнить из карточки').click()
  await expect(title).toHaveValue(elise)
  await expect(page.getByLabel('Уровень сложности')).toHaveValue('3')
  expect(await mine(page)).toHaveLength(3)
  await button(page, 'Искать по названию').click()
  await expect(page.getByRole('searchbox')).toHaveValue('Für Elise')
  await expect(page.getByLabel('Сложность', { exact: true })).toHaveValue('')
})

test('Снятое издание · заявка остаётся, при закрытии обновляется список', async ({ page }) => {
  await buyer(page)
  await add(page, elise, beethoven, 1)
  await page.goto('/requests')
  await button(page, 'Проверить все заявки').click()
  await expect(button(page, 'Открыть ноты')).toBeVisible()
  await page.route('**/api/scores/' + demoId(101), (r) =>
    r.fulfill({ status: 404, json: { error: 'Снято' } }),
  )
  await button(page, 'Открыть ноты').click()
  await expect(page.getByRole('alert')).toContainText('Заявка сохранена')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const current = await mine(page)
  expect(current).toHaveLength(1)
  await page.route(matchAPI, (r) =>
    r.fulfill({ json: [{ request: current[0], status: 'none', editions: [], total: 0 }] }),
  )
  await button(page, 'Закрыть сообщение о ссылке').click()
  await expect(page.getByText('Точных совпадений нет', { exact: true })).toBeVisible()
  await expect(button(page, 'Открыть ноты')).toHaveCount(0)
  expect(await mine(page)).toEqual(current)
})

test('Обновление в другой вкладке и смена аккаунта убирают старые личные данные', async ({ page }) => {
  await buyer(page)
  await add(page, elise, beethoven, 1)
  await page.goto('/requests')
  await expect(button(page, 'Проверить все заявки')).toBeVisible()
  await add(page, elise, beethoven, 2)
  await button(page, 'Проверить все заявки').click()
  await expect(button(page, 'Открыть ноты')).toHaveCount(2)
  await page.getByLabel('Название пьесы').fill('Мой секрет')
  await page.request.post('/api/logout', { data: {} })
  await buyer(page)
  await button(page, 'Проверить ещё раз').click()
  await expect(page.getByRole('alert')).toContainText('Аккаунт изменился')
  await expect(page.getByRole('list', { name: 'Мои заявки' })).toHaveCount(0)
  await expect(page.getByLabel('Название пьесы')).toHaveCount(0)
  expect(await mine(page)).toEqual([])
})
