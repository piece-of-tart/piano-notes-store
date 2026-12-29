import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'
import type { Schema } from '../src/shared'
import { instrument, peak } from './audio'

const scene = (page: Page) => page.getByRole('region', { name: 'Кто за дверью?' })
const button = (page: Page, name: string) => scene(page).getByRole('button', { name, exact: true })
const notes = (page: Page) => page.getByRole('region', { name: 'Ноты к статье' })
const clip = (id: number) => '/api/media/' + demoId(id) + '/full.json'

test('Кто за дверью · сравнение вслепую, выбор сюжета и именно та редакция Грига', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 760 })
  await instrument(page)
  const plays: string[] = []
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/full.json')) plays.push(new URL(request.url()).pathname)
    if (request.method() === 'POST') writes.push(request.url())
  })
  await page.goto('/journal')
  await page.getByRole('button', { name: 'Кино', exact: true }).click()
  await page.getByRole('link', { name: /Кто за дверью/ }).click()
  await expect(page).toHaveURL(/\/journal\/door$/)
  const frame = scene(page)
  const art = frame.getByRole('img', { name: /Пустой зал/ })
  await expect(art).toHaveJSProperty('naturalWidth', 1200)
  await expect(button(page, 'Слушать вариант А')).toBeVisible()
  expect(plays).toEqual([])
  await expect(button(page, 'Тишина')).toHaveAttribute('aria-pressed', 'true')
  const key = practiceKey('guest', demoId(103))
  const original = JSON.stringify({ start: 2000, end: 5000, speed: 0.5, hand: 'left', updatedAt: 12345 })
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, original])
  await button(page, 'Никого').click()
  await expect(frame).toContainText('скамье')
  for (const [index, letter, number, composer] of [
    [0, 'А', 19, 'Роберт Шуман'],
    [1, 'Б', 21, 'Иоганн Себастьян Бах'],
    [2, 'В', 103, 'Эдвард Григ'],
  ] as const) {
    const ready = page.waitForResponse('**' + clip(number))
    await button(page, 'Слушать вариант ' + letter).press('Enter')
    expect((await ready).ok()).toBe(true)
    await expect.poll(() => peak(page), { timeout: 12000 }).toBeGreaterThan(0.001)
    await expect(button(page, 'Остановить вариант ' + letter)).toHaveAttribute('aria-pressed', 'true')
    await expect(frame).not.toContainText(composer)
    await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(0)
    await expect(notes(page).getByRole('button', { name: /Пауза/ })).toHaveCount(0)
    await button(page, ['Старый друг', 'узнайте пьесу', 'Незнакомец'][index]).click()
    await expect(frame).toContainText(composer)
    await expect(button(page, 'Открыть ноты')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await button(page, 'Открыть ноты').click()
  await expect(page).toHaveURL(new RegExp('/journal/door[?]score=' + demoId(103)))
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('img', { name: 'Страница 3 из 4' })).toBeVisible({ timeout: 15000 })
  await expect(modal.getByLabel('Позиция', { exact: true })).toHaveValue('0')
  await expect.poll(() => peak(page)).toBe(0)
  await page.goBack()
  await expect(modal).toHaveCount(0)
  await expect(button(page, 'Незнакомец')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Разучить фрагмент').click()
  await expect(modal.getByLabel('Позиция', { exact: true })).toHaveAttribute('min', '115833')
  await expect(modal.getByLabel('Позиция', { exact: true })).toHaveAttribute('max', '127833')
  await expect(modal.getByRole('img', { name: 'Страница 3 из 4' })).toBeVisible()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await page.goBack()
  await expect(modal).toHaveCount(0)
  await button(page, 'Тишина').click()
  await expect(button(page, 'Никого')).toHaveAttribute('aria-pressed', 'true')
  await expect(frame).not.toContainText('Григ')
  expect(plays).toEqual([clip(19), clip(21), clip(103), clip(103)])
  expect(writes).toEqual([])
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(original)
})

test('Сцена · отмена загрузки, тишина, обычная запись и уход из статьи', async ({ page }) => {
  await instrument(page)
  await page.goto('/journal/door')
  let release!: () => void
  const held = new Promise<void>((r) => {
    release = r
  })
  await page.route(
    '**' + clip(19),
    async (route) => {
      const response = await route.fetch()
      await held
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const request = page.waitForRequest('**' + clip(19))
  await button(page, 'Слушать вариант А').click()
  await request
  await button(page, 'Слушать вариант Б').click()
  release()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await button(page, 'Тишина').click()
  await expect.poll(() => peak(page)).toBe(0)
  await expect(button(page, 'Тишина')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Слушать вариант В').click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await notes(page)
    .getByRole('button', { name: /Слушать — В пещере/ })
    .click()
  const bar = page.getByRole('region', { name: 'MIDI-плеер' })
  await expect(bar).toBeVisible()
  await expect
    .poll(async () => Number(await bar.getByLabel('Позиция', { exact: true }).inputValue()))
    .toBeGreaterThan(0)
  expect(Number(await bar.getByLabel('Позиция', { exact: true }).inputValue())).toBeLessThan(115833)
  await button(page, 'Слушать вариант В').click()
  await expect(bar).toHaveCount(0)
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await page.getByRole('link', { name: 'Все статьи' }).click()
  await expect(page).toHaveURL(/\/journal$/)
  await expect.poll(() => peak(page)).toBe(0)
})

test('Сцена · запись заканчивается через 12 секунд и не продолжает очередь', async ({ page }) => {
  await instrument(page)
  await page.goto('/journal/door')
  const media: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/full.json')) media.push(new URL(req.url()).pathname)
  })
  await notes(page)
    .getByRole('button', { name: /Слушать подряд/ })
    .click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await button(page, 'Слушать вариант А').click()
  const start = Date.now()
  await expect(button(page, 'Остановить вариант А')).toBeVisible()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await expect(button(page, 'Слушать вариант А')).toBeVisible({ timeout: 17000 })
  expect(Date.now() - start).toBeGreaterThanOrEqual(11500)
  await expect.poll(() => peak(page)).toBe(0)
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(0)
  expect(media).toEqual([clip(19)])
})

test('Сцена · обновить список, пропустить недоступную версию и повторить при обрыве связи', async ({
  page,
}) => {
  await instrument(page)
  await page.route('**/api/scores?*', async (route) => {
    const response = await route.fetch()
    const scores: Schema['Catalog'] = await response.json()
    scores.items = scores.items
      .filter((s) => s.id !== demoId(19))
      .map((s) => (s.id === demoId(21) ? { ...s, price: 200, owned: true } : s))
    await route.fulfill({ response, json: scores })
  })
  await page.route('**/api/scores?*', (route) => route.abort(), { times: 1 })
  await page.goto('/journal/door')
  await button(page, 'Загрузить фрагменты ещё раз').click()
  await expect(button(page, 'Слушать вариант В')).toBeVisible()
  await expect(button(page, 'Слушать вариант А')).toHaveCount(0)
  await expect(button(page, 'Слушать вариант Б')).toHaveCount(0)
  await page.route('**' + clip(103), (route) => route.abort(), { times: 1 })
  await button(page, 'Слушать вариант В').click()
  await expect(scene(page).getByRole('alert')).toBeVisible()
  await button(page, 'Слушать вариант В').click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await expect(scene(page).getByRole('alert')).toHaveCount(0)
})
