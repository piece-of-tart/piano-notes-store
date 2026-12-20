import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { instrument, peak } from './audio'
import { demoId } from '../src/collections'
import { cycles } from '../test-support/seed'
import { historyKey } from '../src/recent/listening'
import { orderedEditions } from './score-requests'

const recent = (p: Page) => p.getByRole('button', { name: 'Недавно слушали' })
const sheet = (p: Page) => p.getByRole('dialog', { name: 'Недавно слушали' })
const entries = (p: Page) => sheet(p).getByRole('listitem')
const hearing = (p: Page) => expect.poll(() => peak(p), { timeout: 10000 }).toBeGreaterThan(0.001)
const stored = (page: Page, id?: string) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.ids ?? [], historyKey(id))
const current = (n: number) => '/api/media/' + demoId(n) + '/full.json'
const choose = async (page: Page, level: number, n: number) => {
  await page.goto('/?genre=horror&arranged=true&level=' + level)
  const card = page.getByRole('article')
  await expect(card).toHaveCount(1)
  await card.getByRole('button', { name: /^Слушать —/ }).click()
  await hearing(page)
  await expect.poll(async () => (await stored(page))[0]).toBe(demoId(n))
}

test('История · два уровня одной пьесы, повтор, переход из пустой выдачи, очередь и звук', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 710 })
  await instrument(page)
  await choose(page, 1, 102)
  await choose(page, 2, 103)
  await choose(page, 1, 102)
  await expect.poll(() => stored(page)).toEqual([demoId(102), demoId(103)])
  const filter = '/?q=zzzyyy&level=1&view=list'
  await page.goto(filter)
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await recent(page).press('Enter')
  const rows = entries(page)
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Начальный')
  await expect(rows.nth(1)).toContainText('Средний')
  await expect(rows.nth(0)).toContainText('Фрагмент')
  expect(await sheet(page).evaluate((n) => n.scrollWidth - n.clientWidth)).toBe(0)
  const playing = page.waitForRequest('**' + current(103))
  await rows
    .nth(1)
    .getByRole('button', { name: /Слушать — .*Средний/ })
    .click()
  await playing
  await hearing(page)
  await sheet(page).getByLabel('Выключить звук').click()
  await expect.poll(() => peak(page)).toBe(0)
  await sheet(page).getByLabel('Включить звук').click()
  await hearing(page)
  await rows
    .nth(1)
    .getByRole('button', { name: /Открыть ноты —/ })
    .click()
  await expect(page).toHaveURL(filter + '&score=' + demoId(103))
  await expect(page.getByRole('dialog').getByRole('img', { name: 'Страница 1 из 4' })).toBeVisible({
    timeout: 15000,
  })
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(filter)
  await recent(page).click()
  await expect(rows.nth(0)).toContainText('Средний')
  await page.keyboard.press('Escape')
  await expect(recent(page)).toBeFocused()
  await page.goto('/?collection=childrens-album')
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await expect.poll(async () => (await stored(page))[0]).toBe(demoId(26))
  await page.getByRole('region', { name: 'MIDI-плеер' }).getByLabel('Следующая пьеса').click()
  await expect.poll(async () => (await stored(page)).slice(0, 2)).toEqual([demoId(38), demoId(26)])
})

test('История · не пишет сравнения, сбои и недогруженные записи, не возвращает удалённое', async ({
  page,
}) => {
  await instrument(page)
  await page.goto('/?genre=horror&arranged=true')
  await page.getByRole('button', { name: /Сравнить уровни —/ }).click()
  await page.getByRole('button', { name: 'Слушать тему · Средний' }).click()
  await hearing(page)
  await page.keyboard.press('Escape')
  expect(await stored(page)).toEqual([])
  await page.route('**' + current(18), (r) => r.abort(), { times: 1 })
  await page
    .getByRole('article')
    .getByRole('button', { name: /Слушать —/ })
    .click()
  await expect(page.getByRole('region', { name: 'MIDI-плеер' }).getByRole('alert')).toBeVisible()
  expect(await stored(page)).toEqual([])
  await choose(page, 1, 102)
  await page.reload()
  await recent(page).click()
  let release!: () => void
  const gate = new Promise<void>((r) => {
    release = r
  })
  await page.route('**' + current(102), async (r) => {
    await gate
    await r.continue()
  })
  const loading = page.waitForRequest('**' + current(102))
  const row = entries(page).first()
  await row.getByRole('button', { name: /^Слушать —/ }).click()
  await loading
  await row.getByRole('button', { name: /Убрать из истории/ }).click()
  release()
  await hearing(page)
  await expect(entries(page)).toHaveCount(0)
  expect(await stored(page)).toEqual([])
  await sheet(page)
    .getByRole('button', { name: /Пауза ·/ })
    .click()
  await page.keyboard.press('Escape')
  await page
    .getByRole('article')
    .getByRole('button', { name: /^Слушать —/ })
    .click()
  await hearing(page)
  expect(await stored(page)).toEqual([])
})

test('История · пауза, избранное, очистка с отменой и удаление в другой вкладке', async ({
  page,
  context,
}) => {
  await instrument(page)
  await choose(page, 2, 103)
  await recent(page).click()
  await entries(page)
    .getByLabel(/В избранное/)
    .click()
  const keep = sheet(page).getByRole('checkbox', { name: 'Сохранять историю' })
  await keep.uncheck()
  await page.goto('/?q=' + encodeURIComponent('Лунная дорожка'))
  await page
    .getByRole('article')
    .getByRole('button', { name: /^Слушать —/ })
    .click()
  await hearing(page)
  await recent(page).click()
  await expect(keep).not.toBeChecked()
  await expect(entries(page)).toHaveCount(1)
  await expect(entries(page)).toContainText('Средний')
  await keep.check()
  await sheet(page).getByRole('button', { name: 'Очистить' }).click()
  await sheet(page).getByRole('button', { name: 'Отмена' }).click()
  await expect(entries(page)).toHaveCount(1)
  const other = await context.newPage()
  await other.goto('/favorites')
  await expect(other.getByRole('article')).toHaveCount(1)
  await recent(other).click()
  await sheet(other).getByRole('button', { name: 'Очистить' }).click()
  await sheet(other).getByRole('button', { name: 'Удалить историю' }).click()
  await expect(entries(page)).toHaveCount(0)
  await expect(entries(other)).toHaveCount(0)
  await sheet(other).getByRole('button', { name: 'Закрыть' }).click()
  await expect(other.getByRole('article')).toContainText('Средний')
  await other.close()
  expect(await stored(page)).toEqual([])
})

test('История · медленный ответ сессии, отдельные списки, смена доступа после покупки', async ({ page }) => {
  await instrument(page)
  const account = await page.request.post('/api/register', {
    data: { name: 'Ася', email: randomUUID() + '@piano.test', password: 'piano-demo' },
  })
  expect(account.ok()).toBe(true)
  const { id } = await account.json()
  expect(id).toBeTruthy()
  let release!: () => void
  const gate = new Promise<void>((r) => {
    release = r
  })
  await page.route(
    '**/api/me',
    async (r) => {
      await gate
      await r.continue()
    },
    { times: 1 },
  )
  await page.goto('/?q=' + encodeURIComponent('Лунная дорожка'))
  const card = page.getByRole('article')
  await card.getByRole('button', { name: /Слушать —/ }).click()
  await hearing(page)
  await expect(recent(page)).toBeDisabled()
  expect(await stored(page)).toEqual([])
  release()
  await expect.poll(() => stored(page, id)).toEqual([demoId(1)])
  expect(await stored(page)).toEqual([])
  await recent(page).click()
  await expect(entries(page)).toContainText('Превью')
  const order = await (
    await page.request.post('/api/orders', { data: { scoreId: demoId(1), key: randomUUID() } })
  ).json()
  const result = await page.request.post('/api/orders/' + order.id + '/simulate', {
    data: { status: 'paid' },
  })
  expect((await result.json()).status).toBe('paid')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(entries(page)).toHaveCount(1)
  await expect(entries(page)).not.toContainText('Превью')
  const full = page.waitForRequest('**' + current(1))
  await entries(page)
    .getByRole('button', { name: /Слушать —/ })
    .click()
  await full
  await hearing(page)
  expect((await page.request.post('/api/logout')).ok()).toBe(true)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(sheet(page)).toHaveCount(0)
  await recent(page).click()
  await expect(entries(page)).toHaveCount(0)
  expect(await stored(page)).toEqual([])
})

test('История · недоступные издания и сбой сети не подменяют точную версию', async ({ page }) => {
  await page.goto('/favorites')
  await page.evaluate(({ key, ids }) => localStorage.setItem(key, JSON.stringify({ ids })), {
    key: historyKey(),
    ids: [demoId(999999), demoId(103)],
  })
  await page.route(orderedEditions, (r) => r.abort(), { times: 1 })
  await recent(page).click()
  await expect(sheet(page).getByRole('alert')).toBeVisible()
  await expect(entries(page)).toHaveCount(0)
  await sheet(page).getByRole('button', { name: 'Повторить' }).click()
  await expect(entries(page)).toHaveCount(1)
  await expect(entries(page)).toContainText('Средний')
  await expect(sheet(page)).toContainText('Вне каталога · 1')
  await sheet(page).getByRole('button', { name: 'Убрать недоступные' }).click()
  expect(await stored(page)).toEqual([demoId(103)])
})

test('Новинки · прямой вход, фильтры, порядок сборников и переход к последнему выпуску', async ({ page }) => {
  await page.goto('/')
  const latest = page.getByRole('link', { name: 'Новинки', exact: true })
  await latest.click()
  await expect(page).toHaveURL('/?sort=new')
  await expect(page.getByLabel('Сортировка')).toHaveValue('new')
  await expect(page.getByRole('region', { name: 'Подборки' })).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(12)
  await page.getByLabel('Сложность', { exact: true }).selectOption('1')
  await page.getByLabel('Цена', { exact: true }).selectOption('0')
  await expect(page.getByRole('article').first()).toContainText('Начальный')
  await page.reload()
  await expect(page.getByLabel('Сортировка')).toHaveValue('new')
  await expect(page.getByLabel('Сложность', { exact: true })).toHaveValue('1')
  await expect(page.getByLabel('Цена', { exact: true })).toHaveValue('0')
  await page.goto('/?maxPrice=0')
  const shelf = page.getByRole('region', { name: 'Новое в классике' })
  const newest = [...cycles].sort((a, b) => Math.max(...b.editions) - Math.max(...a.editions))
  const cards = shelf.getByRole('link')
  await expect(cards).toHaveCount(4)
  for (const [i, c] of newest.slice(0, 4).entries())
    await expect(cards.nth(i)).toHaveAttribute('href', '/?collection=' + c.key)
  await cards.first().click()
  await expect(page.getByRole('article')).toHaveCount(newest[0].editions.length)
})
