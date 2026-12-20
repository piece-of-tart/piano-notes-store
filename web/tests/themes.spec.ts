import { test, expect, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'
import type { Schema } from '../src/shared'
import { instrument, peak } from './audio'

const medium = demoId(105)
const compare = (page: Page) => page.getByRole('region', { name: 'Сравнение на слух' })
const hear = (page: Page, name: string) =>
  compare(page).getByRole('button', { name: 'Слушать тему · ' + name, exact: true })
const toggle = (page: Page) => compare(page).getByRole('button', { name: /Одна тема на слух/ })
const clip = (number: number) => '/api/media/' + demoId(number) + '/full.json'
const lookup = (url: URL) =>
  url.pathname === '/api/scores' &&
  !!url.searchParams.get('ids')?.split(',').includes(medium) &&
  url.searchParams.get('maxPrice') === '0'

test('Одна тема · прослушивание не подменяет ноты и занятие, выбор уровня открывает ровно его', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  await instrument(page)
  const key = practiceKey('guest', medium)
  const previous = JSON.stringify({ start: 20000, end: 26000, speed: 0.5, hand: 'left', updatedAt: 12345 })
  await page.addInitScript(({ key, previous }) => localStorage.setItem(key, previous), { key, previous })
  const calls: string[] = []
  const papers: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname.endsWith('/full.json') || lookup(url)) calls.push(url.pathname)
    if (url.pathname.startsWith('/api/media/') && url.pathname.endsWith('/pdf')) papers.push(url.pathname)
  })
  await page.goto('/?arranged=true&score=' + demoId(22))
  const modal = page.getByRole('dialog')
  const levels = modal.getByRole('group', { name: 'Сложность аранжировки' })
  const selected = levels.getByRole('button', { name: 'Сложный', exact: true })
  const position = modal.getByLabel('Позиция', { exact: true })
  await expect(selected).toHaveAttribute('aria-pressed', 'true')
  await expect(modal.getByRole('img', { name: /Страница 1 из/ })).toBeVisible()
  expect(calls).toEqual([])
  await toggle(page).press('Enter')
  await expect(hear(page, 'Начальный')).toBeVisible()
  expect(calls).toEqual(['/api/scores'])
  for (const [name, n] of [
    ['Начальный', 104],
    ['Сложный', 22],
    ['Средний', 105],
  ] as const) {
    await hear(page, name).press('Enter')
    await expect.poll(() => peak(page), { timeout: 10000 }).toBeGreaterThan(0.001)
    await expect(compare(page).getByRole('button', { name: 'Остановить тему · ' + name })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(selected).toHaveAttribute('aria-pressed', 'true')
    await expect(position).toBeDisabled()
    await expect(modal.getByLabel('Скорость')).toBeDisabled()
    expect(calls.at(-1)).toBe(clip(n))
    expect(await compare(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  expect(papers).toEqual(['/api/media/' + demoId(22) + '/pdf'])
  await expect(page).toHaveURL(new RegExp(demoId(22)))
  await expect(compare(page)).toContainText('синкопа')
  await compare(page)
    .getByRole('button', { name: /Открыть ноты · Средний/ })
    .click()
  await expect(page).toHaveURL(new RegExp(medium))
  await expect(levels.getByRole('button', { name: 'Средний', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect.poll(() => peak(page)).toBe(0)
  await expect(modal.getByRole('img', { name: 'Страница 1 из 2' })).toBeVisible()
  await toggle(page).click()
  await compare(page).getByRole('button', { name: 'Разучить на 0,75×' }).click()
  await expect.poll(() => peak(page), { timeout: 10000 }).toBeGreaterThan(0.001)
  await expect(position).toHaveAttribute('min', '7031')
  await expect(position).toHaveAttribute('max', '14531')
  await expect(modal.getByLabel('Скорость')).toHaveValue('0.75')
  await compare(page).getByRole('button', { name: 'Завершить повтор' }).click()
  await expect.poll(() => peak(page)).toBe(0)
  await hear(page, 'Средний').click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await modal.getByRole('button', { name: 'Ноты на весь экран' }).click()
  await expect.poll(() => peak(page)).toBe(0)
  await page.keyboard.press('Escape')
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(previous)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\?arranged=true$/)
})

test('Одна тема · после сбоя нет доступа к платным или исчезнувшим соседним изданиям', async ({ page }) => {
  let attempt = 0
  const files: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/full.json')) files.push(req.url())
  })
  await page.route(lookup, async (route) => {
    attempt++
    if (attempt === 1) return route.fulfill({ status: 503, json: { error: 'Временно недоступно' } })
    const result = await route.fetch()
    const { items } = (await result.json()) as Schema['Catalog']
    const changed = items
      .filter((s) => attempt > 2 || s.id !== demoId(104))
      .map((s) => (s.id === medium ? { ...s, price: 200, owned: true } : s))
    return route.fulfill({ json: { items: changed, total: changed.length } })
  })
  await page.goto('/?score=' + demoId(22))
  await toggle(page).click()
  const retry = compare(page).getByRole('button', { name: 'Проверить ещё раз' })
  await expect(compare(page)).toContainText('Не удалось проверить')
  await retry.click()
  await expect(compare(page)).toContainText('две доступные версии')
  await retry.click()
  await expect(hear(page, 'Начальный')).toBeVisible()
  await expect(hear(page, 'Средний')).toHaveCount(0)
  await expect(hear(page, 'Сложный')).toBeVisible()
  expect(files).toEqual([])
})

test('Одна тема · все версии Грига, Бетховена, Шопена и Шумана звучат, при сворачивании звук прекращается', async ({
  page,
}) => {
  await instrument(page)
  for (const [n, choices] of [
    [13, [101, 13]],
    [16, [128, 16]],
    [18, [102, 103, 18]],
    [19, [129, 19]],
    [34, [130, 34]],
  ] as const) {
    await page.goto('/?score=' + demoId(n))
    await toggle(page).click()
    await expect(compare(page).getByRole('button', { name: /Слушать тему/ })).toHaveCount(choices.length)
    for (const [j, id] of choices.entries()) {
      const response = page.waitForResponse('**' + clip(id))
      await hear(page, ['Начальный', 'Средний', 'Сложный'][j]).click()
      expect((await response).ok()).toBe(true)
      await expect.poll(() => peak(page), { timeout: 10000 }).toBeGreaterThan(0.001)
    }
    await toggle(page).click()
    await expect.poll(() => peak(page)).toBe(0)
    await expect(compare(page).getByRole('button', { name: /Остановить тему/ })).toHaveCount(0)
  }
})

test('Регтайм · сравнение прямо в журнале использует одну загрузку, переход к нотам останавливает пример', async ({
  page,
}) => {
  await instrument(page)
  const calls: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname === '/api/scores' && url.searchParams.has('ids'))
      calls.push(url.searchParams.get('ids')!)
  })
  await page.goto('/journal/ragtime')
  await hear(page, 'Средний').click()
  await expect.poll(() => peak(page), { timeout: 12000 }).toBeGreaterThan(0.001)
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(0)
  expect(calls).toEqual([[104, 105, 22].map(demoId).join(',')])
  await compare(page)
    .getByRole('button', { name: /Открыть ноты · Средний/ })
    .click()
  await expect(page).toHaveURL(new RegExp('/journal/ragtime[?]score=' + medium))
  await expect.poll(() => peak(page)).toBe(0)
  await expect(page.getByRole('dialog').getByRole('img', { name: 'Страница 1 из 2' })).toBeVisible()
  await page.goBack()
  await expect(hear(page, 'Средний')).toHaveAttribute('data-selected', 'true')
})
