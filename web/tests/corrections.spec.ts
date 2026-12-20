import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import type { Schema } from '../src/shared'

const scoreId = demoId(103)
const path = '/api/scores/' + scoreId + '/corrections'
const player = (page: Page) => page.getByRole('region', { name: 'MIDI-плеер' })
const sheet = (page: Page, n: number) => page.getByRole('img', { name: 'Страница ' + n + ' из 4' })
const form = (page: Page) => page.getByRole('dialog', { name: 'Сообщить об ошибке' })
const history = (page: Page) => page.getByRole('dialog', { name: 'Мои замечания' })

async function openQueue(page: Page, role: 'seller' | 'moderator') {
  const data = { email: role + '@piano.test', password: 'piano-demo' }
  await expect(await page.request.post('/api/login', { data })).toBeOK()
  await page.goto(role === 'moderator' ? '/moderation' : '/studio')
  const queue = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/corrections')
  await page.getByRole('button', { name: 'Замечания', exact: true }).click()
  expect((await queue).ok()).toBe(true)
}

test('Замечания · видимая страница и время записи, потеря ответа, решение и передача продавцу', async ({
  page,
  browser,
  baseURL,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  const data = { name: 'Алиса Примерова', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const account = await (await page.request.post('/api/register', { data })).json()
  const headers = { 'X-Piano-Account': account.id }
  const readerReports = async () => (await page.request.get(path, { headers })).json()
  await page.goto('/?score=' + scoreId)
  await expect(sheet(page, 1)).toBeVisible({ timeout: 15000 })
  const position = player(page).getByLabel('Позиция', { exact: true })
  await player(page)
    .getByRole('button', { name: /Слушать —/ })
    .click()
  await expect.poll(async () => Number(await position.inputValue()), { timeout: 15000 }).toBeGreaterThan(0)
  await player(page)
    .getByRole('button', { name: /Пауза —/ })
    .click()
  await position.fill('62500')
  await expect(sheet(page, 2)).toBeVisible()
  await page.getByLabel('Перейти на страницу').selectOption('4')
  await expect(sheet(page, 4)).toBeVisible()
  await page.getByRole('button', { name: 'Сообщить об ошибке' }).click()
  const dialog = form(page)
  await expect(dialog).toContainText('Средний уровень · 4 стр.')
  await expect(dialog.getByLabel('Страница')).toHaveValue('4')
  await expect(dialog.getByRole('checkbox', { name: 'Время записи 1:02,5' })).toBeChecked()
  await dialog.getByLabel('В чём проблема?').selectOption('mismatch')
  await dialog.getByLabel('Такт').fill('26')
  await dialog.getByLabel('Рука').selectOption('left')
  expect(await readerReports()).toEqual([])
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)

  // The write succeeded, but the client never received the response.
  await page.route(
    '**' + path,
    async (route) => {
      expect((await route.fetch()).ok()).toBe(true)
      await route.abort()
    },
    { times: 1 },
  )
  const submit = dialog.getByRole('button', { name: 'Отправить редактору' })
  await submit.click()
  await expect(dialog.getByRole('alert')).toContainText('Сервер недоступен')
  await expect(dialog.getByLabel('Такт')).toHaveValue('26')
  await submit.click()
  await expect(history(page).getByRole('status')).toContainText('Отправлено редактору')
  const reports: Schema['Corrections'] = await readerReports()
  expect(reports).toHaveLength(1)
  expect(reports[0]).toMatchObject({
    scoreId,
    kind: 'mismatch',
    page: 4,
    positionMs: 62500,
    bar: 26,
    hand: 'left',
    status: 'pending',
  })
  const number = reports[0].id.slice(0, 8)
  await expect(history(page)).toContainText(number)
  await page.keyboard.press('Escape')
  await expect(history(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Сообщить об ошибке' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Сообщить об ошибке' })).toBeInViewport()
  await expect(sheet(page, 4)).toBeVisible()

  const moderator = await browser.newPage({ baseURL, viewport: page.viewportSize() })
  const seller = await browser.newPage({ baseURL, viewport: page.viewportSize() })
  const row = (p: Page) => p.getByRole('article').filter({ hasText: number })
  try {
    await openQueue(seller, 'seller')
    await expect(row(seller)).toHaveCount(0)
    await openQueue(moderator, 'moderator')
    const report = row(moderator)
    await expect(report).toContainText('Стр. 4 · такт 26 · левая рука · 1:02,5')
    await expect(report).not.toContainText(data.name)
    await expect(report).not.toContainText(data.email)
    await report.getByRole('button', { name: 'Проверить место' }).click()
    await report.getByRole('button', { name: 'Открыть стр. 4' }).click()
    await expect(sheet(moderator, 4)).toBeVisible({ timeout: 15000 })
    const timeline = player(moderator).getByLabel('Позиция', { exact: true })
    await expect(timeline).toBeDisabled()
    await moderator.keyboard.press('Escape')
    await report.getByRole('button', { name: 'Слушать с 1:02,5' }).click()
    await expect
      .poll(async () => Number(await timeline.inputValue()), { timeout: 15000 })
      .toBeGreaterThan(62500)
    await expect(sheet(moderator, 4)).toBeVisible()
    await moderator.keyboard.press('Escape')
    await report.getByRole('button', { name: 'Подтвердить ошибку' }).click()
    await expect(moderator.getByRole('status').filter({ hasText: number })).toContainText('Подтверждено')
    await seller.getByRole('button', { name: 'Обновить список' }).click()
    await expect(row(seller)).toContainText('Звук расходится с нотами')
    await row(seller).getByRole('button', { name: 'Проверить место' }).click()
    await expect(row(seller).getByRole('button', { name: 'Открыть стр. 4' })).toBeVisible()
    await expect(row(seller).getByRole('button', { name: 'Подтвердить ошибку' })).toHaveCount(0)
    for (const staff of [moderator, seller])
      expect(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.reload()
    await page.getByRole('button', { name: 'Мои замечания' }).click()
    await expect(history(page).getByRole('listitem')).toContainText('Подтверждено')
    await expect(history(page)).toContainText('Исправление может выйти позже')
    await history(page).getByRole('button', { name: 'Вернуться к нотам' }).click()
    await expect(page.getByRole('button', { name: 'Мои замечания' })).toBeFocused()
    await expect(page.getByRole('button', { name: 'Мои замечания' })).toBeInViewport()
  } finally {
    await moderator.close()
    await seller.close()
  }
})

test('Замечания · смена уровня не переносит запись, страницу или замечания другого издания', async ({
  page,
}) => {
  const data = { name: 'Елена', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  await expect(await page.request.post('/api/register', { data })).toBeOK()
  await page.goto('/?score=' + scoreId)
  await expect(sheet(page, 1)).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Сообщить об ошибке' }).click()
  const dialog = form(page)
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  const number = dialog.getByLabel('Страница')
  await number.fill('5')
  await dialog.getByLabel('В чём проблема?').selectOption('notation')
  await dialog.getByRole('button', { name: 'Отправить редактору' }).click()
  await expect(number).toBeFocused()
  await number.fill('3')
  await dialog.getByRole('button', { name: 'Отправить редактору' }).click()
  await expect(history(page)).toContainText('Стр. 3')
  await history(page).getByRole('button', { name: 'Вернуться к нотам' }).click()
  const levels = page.getByRole('group', { name: 'Сложность аранжировки' })
  await levels.getByRole('button', { name: 'Начальный' }).click()
  await expect(page).toHaveURL(new RegExp(demoId(102)))
  await expect(levels.getByRole('button', { name: 'Начальный' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Мои замечания' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Сообщить об ошибке' }).click()
  await expect(dialog).toContainText('Начальный уровень')
  await expect(number).toHaveValue('1')
  await expect(dialog.getByLabel('В чём проблема?')).toHaveValue('')
})

test('Замечания · следующая страница очереди и снятая редакция вне каталога', async ({ page }) => {
  // Simulate a withdrawal without changing a published catalog item.
  const edition = await (await page.request.get('/api/scores/' + scoreId)).json()
  const reports: Schema['Corrections'] = Array.from({ length: 21 }, () => ({
    id: randomUUID(),
    scoreId,
    title: edition.title,
    composer: edition.composer,
    arranger: edition.arranger,
    level: edition.level,
    kind: 'legibility',
    status: 'pending',
    page: 3,
    unlisted: true,
    createdAt: new Date().toISOString(),
  }))
  const last = reports.at(-1)!
  await page.route('**/api/corrections?*', (route) => {
    const params = new URL(route.request().url()).searchParams
    const start = Number(params.get('offset'))
    return route.fulfill({ json: reports.slice(start, start + Number(params.get('limit'))) })
  })
  await page.route('**/api/scores/' + scoreId, (route) =>
    route.fulfill({ json: { ...edition, arrangements: undefined, state: 'unlisted' } }),
  )
  await openQueue(page, 'moderator')
  const pages = page.getByRole('navigation', { name: 'Страницы замечаний' })
  await expect(page.getByRole('article')).toHaveCount(20)
  await pages.getByRole('button', { name: 'Далее' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  const row = page.getByRole('article').filter({ hasText: last.id.slice(0, 8) })
  await expect(row).toContainText('Снято с продажи')
  await row.getByRole('button', { name: 'Проверить место' }).click()
  await row.getByRole('button', { name: 'Открыть стр. 3' }).click()
  await expect(sheet(page, 3)).toBeVisible({ timeout: 15000 })
  await page.keyboard.press('Escape')
  await expect(row.getByRole('button', { name: /Слушать с/ })).toHaveCount(0)
  await expect(pages.getByRole('button', { name: 'Далее' })).toBeDisabled()
  await pages.getByRole('button', { name: 'Назад' }).click()
  await expect(page.getByRole('article')).toHaveCount(20)
})
