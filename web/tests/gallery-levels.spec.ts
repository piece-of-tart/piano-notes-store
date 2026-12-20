import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { instrument, peak } from './audio'
import type { Schema } from '../src/shared'

const trigger = (page: Page) =>
  page.getByRole('button', { name: 'Сравнить уровни — В пещере горного короля' })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Сравнить уровни' })
const hear = (page: Page, level: string) =>
  dialog(page).getByRole('button', { name: 'Слушать тему · ' + level })
const open = (page: Page, level: string) =>
  dialog(page).getByRole('button', { name: 'Открыть ноты · ' + level })
const params = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams)
const path = (n: number) => '/api/media/' + demoId(n) + '/full.json'
const listen = (page: Page) => expect.poll(() => peak(page), { timeout: 10000 }).toBeGreaterThan(0.001)
const silent = (page: Page) => expect.poll(() => peak(page)).toBe(0)
const selection = (url: URL) =>
  url.pathname === '/api/scores' && url.searchParams.get('ids')?.split(',').includes(demoId(102)) === true

test('Галерея · одно сравнение на все уровни, нажатие по обложке и возврат к фильтрам', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 740 })
  await instrument(page)
  const requests: string[] = []
  const filters = { arranged: 'true', genre: 'horror', level: '1', keys: '36-96', maxPrice: '0' }
  page.on('request', (req) => {
    const u = new URL(req.url())
    if (selection(u) || u.pathname.startsWith('/api/media/')) requests.push(u.pathname)
  })
  await page.goto('/?' + new URLSearchParams(filters))
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(trigger(page)).toBeVisible()
  expect(requests).toEqual([])
  await trigger(page).click()
  const box = dialog(page)
  await expect(box.getByRole('region', { name: 'Начальный' })).toContainText('На карточке')
  await expect(box.getByRole('region', { name: 'Начальный' })).toContainText('Учебный фрагмент')
  await expect(box.getByRole('region', { name: 'Средний' })).toContainText('Полная учебная версия')
  await expect(box.getByRole('region', { name: 'Средний' })).toContainText('B1')
  await expect(box.getByRole('region', { name: 'Сложный' })).toContainText('Оригинал целиком')
  expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
  expect(requests).toEqual(['/api/scores'])
  for (const [level, n] of [
    ['Начальный', 102],
    ['Средний', 103],
    ['Сложный', 18],
  ] as const) {
    await hear(page, level).click()
    await listen(page)
    await expect(box.getByRole('button', { name: 'Остановить · ' + level })).toBeVisible()
    expect(requests.at(-1)).toBe(path(n))
    await expect(page.locator('.player.floating')).toHaveCount(0)
  }
  expect(requests).toEqual(['/api/scores', path(102), path(103), path(18)])
  expect(params(page)).toEqual(filters)
  await open(page, 'Средний').click()
  await silent(page)
  await expect(box).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(page.getByRole('img', { name: 'Страница 1 из 4' })).toBeVisible({ timeout: 15000 })
  await expect.poll(() => params(page)).toEqual({ ...filters, score: demoId(103) })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('article')).toContainText('Начальный')
  expect(params(page)).toEqual(filters)
})

test('В списке · обычный трек переживает отмену, задержанный MIDI не сменяет новую версию', async ({
  page,
}) => {
  await instrument(page)
  await page.goto('/?view=list&arranged=true&genre=horror')
  const play = page.getByRole('article').getByRole('button', { name: /^Слушать —/ })
  await play.click()
  await listen(page)
  await trigger(page).press('Enter')
  await expect(hear(page, 'Начальный')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger(page)).toBeFocused()
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toBeVisible()
  await listen(page)
  let release!: () => void
  const gate = new Promise<void>((r) => {
    release = r
  })
  await page.route('**' + path(102), async (route) => {
    await gate
    await route.continue().catch(() => {})
  })
  await trigger(page).click()
  await dialog(page)
    .getByRole('button', { name: /Пауза · В пещере/ })
    .click()
  await silent(page)
  const request = page.waitForRequest('**' + path(102))
  await hear(page, 'Начальный').click()
  await request
  await hear(page, 'Средний').press('Enter')
  release()
  await listen(page)
  await expect(dialog(page).getByRole('button', { name: 'Остановить · Средний' })).toBeVisible()
  await page.keyboard.press('Escape')
  await silent(page)
  await expect(trigger(page)).toBeFocused()
  expect(params(page)).toEqual({ view: 'list', arranged: 'true', genre: 'horror' })
})

test('Версии · не подставляет старые ноты после отзыва, даёт повторить запрос', async ({ page }) => {
  let calls = 0
  await page.route(selection, async (route) => {
    calls++
    if (calls === 1) return route.abort()
    const response = await route.fetch()
    const data: Schema['Catalog'] = await response.json()
    if (calls === 2) data.items = data.items.filter((s) => s.id !== demoId(18))
    await route.fulfill({ response, json: data })
  })
  await page.goto('/?genre=horror&arranged=true')
  await trigger(page).click()
  const box = dialog(page)
  const again = box.getByRole('button', { name: 'Проверить ещё раз' })
  await expect(box).toContainText('Не удалось проверить')
  await again.click()
  await expect(box).toContainText('две опубликованные версии')
  await expect(box.getByRole('button', { name: /Открыть ноты/ })).toHaveCount(0)
  await again.click()
  await expect(hear(page, 'Сложный')).toBeVisible()
  expect(calls).toBe(3)
  await page.mouse.click(1, 1)
  await expect(box).toHaveCount(0)
})

test('Галерея · у каждой учебной версии сведения о полноте соответствуют её нотам', async ({ page }) => {
  await page.goto('/?arranged=true')
  const buttons = page.getByRole('button', { name: /^Сравнить уровни — / })
  await expect(buttons.first()).toBeVisible()
  const count = await buttons.count()
  expect(count).toBeGreaterThanOrEqual(6)
  for (const button of await buttons.all()) {
    const query = page.waitForResponse((r) => {
      const url = new URL(r.url())
      return (
        url.pathname === '/api/scores' &&
        url.searchParams.get('sort') === 'selection' &&
        url.searchParams.has('ids')
      )
    })
    await button.click()
    const data: Schema['Catalog'] = await (await query).json()
    await expect(dialog(page).getByRole('region')).toHaveCount(data.items.length)
    for (const s of data.items) {
      const row = dialog(page).getByRole('region', { name: ['', 'Начальный', 'Средний', 'Сложный'][s.level] })
      await expect(row).toContainText(s.pages + ' стр.')
      if (s.excerpt) await expect(row).toContainText('Учебный фрагмент')
      else await expect(row).not.toContainText('Учебный фрагмент')
    }
    await page.keyboard.press('Escape')
  }
})

test('Сравнение · после покупки в другой вкладке тот же уровень получает полную запись', async ({ page }) => {
  await instrument(page)
  let owned = false
  const files: string[] = []
  const preview = path(18).replace('full.json', 'preview.json')
  // Simulate a seller edition with the public demo's full track and a sample
  // from the paid demo catalog. Neither the order nor the media are modified.
  await page.route(
    (url) => url.pathname === '/api/scores',
    async (route) => {
      const response = await route.fetch()
      const data: Schema['Catalog'] = await response.json()
      for (const s of data.items) {
        for (const a of s.arrangements ?? []) {
          if (a.id === demoId(18)) a.price = 35000
        }
        if (s.id === demoId(18)) Object.assign(s, { price: 35000, previewMs: 12000, owned })
      }
      await route.fulfill({ response, json: data })
    },
  )
  await page.route('**' + preview, async (route) => {
    const sample = new URL(preview.replace(demoId(18), demoId(1)), route.request().url())
    await route.fulfill({ response: await route.fetch({ url: sample.href }) })
  })
  page.on('request', (req) => {
    const pathname = new URL(req.url()).pathname
    if (pathname.startsWith('/api/media/')) files.push(pathname)
  })
  await page.goto('/?genre=horror&arranged=true&level=3')
  await trigger(page).click()
  const hard = dialog(page).getByRole('region', { name: 'Сложный' })
  const play = hard.getByRole('button', { name: /Слушать начало/ })
  await expect(hard).toContainText('Превью 0:12')
  await play.click()
  await listen(page)
  expect(files).toEqual([preview])
  owned = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(hard).toContainText('Доступно')
  await expect(hard).not.toContainText('Превью')
  await silent(page)
  await play.click()
  await listen(page)
  expect(files).toEqual([preview, path(18)])
  await page.keyboard.press('Escape')
  await silent(page)
})
