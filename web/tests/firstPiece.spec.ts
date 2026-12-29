import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import type { Schema } from '../src/shared'

const trigger = (page: Page) => page.getByRole('button', { name: 'С чего начать?', exact: true })
const guide = (page: Page) => page.getByRole('region', { name: 'Первая пьеса' })
const menuets = (url: URL) =>
  url.pathname === '/api/scores' &&
  url.searchParams.get('ids')?.split(',').sort().join(',') === [106, 107, 108].map(demoId).join(',')

test('Первая пьеса · одна проверка по запросу, прослушивание и возврат к выбранной задаче', async ({
  page,
}) => {
  const checks: string[] = []
  const playback: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (menuets(url)) checks.push(req.headers()['x-piano-account'])
    if (url.pathname.endsWith('/full.json')) playback.push(url.pathname)
  })
  await page.goto('/?q=Beethoven&level=2&maxPrice=0&view=list')
  await expect(page.getByRole('article').first()).toBeVisible()
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false')
  const before = page.url()
  expect(checks).toEqual([])
  await trigger(page).press('Enter')
  const panel = guide(page)
  const first = panel.getByRole('radio', { name: 'Играть правой под бас' })
  await expect(first).toBeChecked()
  await expect(panel.getByRole('heading')).toHaveText('Менуэт соль мажор, BWV Anh. 114')
  await first.press('ArrowDown')
  await expect(panel.getByRole('radio', { name: 'Считать до трёх' })).toBeChecked()
  await expect(panel.getByRole('heading')).toHaveText('Менуэт фа мажор, KV 2')
  expect(playback).toEqual([])
  const track = '/api/media/' + demoId(108) + '/full.json'
  const response = page.waitForResponse('**' + track)
  await panel.getByRole('button', { name: /Слушать — Менуэт фа мажор/ }).press('Enter')
  expect((await response).ok()).toBe(true)
  await panel.getByRole('button', { name: /Пауза/ }).press('Enter')
  const rhythm = panel.getByRole('radio', { name: /Передавать ритм/ })
  await rhythm.check()
  await expect(panel).toContainText('в четвёртом их подхватывает левая')
  const open = panel.getByRole('button', { name: 'Открыть ноты' })
  await open.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Менуэт соль минор, BWV Anh. 115' })).toBeVisible()
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(107))
  await page.goBack()
  await expect(page).toHaveURL(before)
  await expect(open).toBeFocused()
  await expect(rhythm).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(trigger(page)).toBeFocused()
  await expect(panel).toBeHidden()
  await expect(page.getByLabel('Сложность', { exact: true })).toHaveValue('2')
  expect(checks).toEqual(['guest'])
  expect(playback).toEqual([track])
})

test('Первая пьеса · на телефоне сохраняем диапазон и объясняем, когда клавиш не хватает', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.addInitScript(() => localStorage.setItem('pianoforma.instrument', '60-62'))
  await page.goto('/?q=Elise')
  await trigger(page).click()
  const panel = guide(page)
  await expect(panel).toContainText('В диапазон C4–D4 не помещается ни один из этих менуэтов')
  await expect(panel.getByRole('radio')).toHaveCount(0)
  await expect(page).not.toHaveURL(/keys=/)
  await panel.getByRole('button', { name: 'Проверить клавиши' }).press('Enter')
  const picker = page.getByRole('dialog', { name: 'Подбор по клавишам' })
  await picker.getByLabel('Диапазон клавиатуры').selectOption('36-84')
  await picker.getByRole('button', { name: 'Показать подходящие ноты' }).click()
  await expect(panel.getByRole('radio')).toHaveCount(3)
  await expect(page).toHaveURL(/keys=36-84/)
  await expect(page.getByRole('searchbox')).toHaveValue('Elise')
  for (const goal of await panel.getByRole('radio').all()) {
    await goal.check()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  }
})

test('Первая пьеса · повтор после ошибки, отсутствие издания и снятие всех трёх', async ({ page }) => {
  let attempts = 0
  await page.route(menuets, async (route) => {
    attempts++
    if (attempts === 1) return route.fulfill({ status: 503, json: { error: 'Ошибка' } })
    if (attempts === 2) {
      const response = await route.fetch()
      const data: Schema['Catalog'] = await response.json()
      const items = data.items.filter((s) => s.id !== demoId(106))
      return route.fulfill({ json: { items, total: items.length } })
    }
    return route.fulfill({ json: { items: [], total: 0 } })
  })
  await page.goto('/?level=1')
  await trigger(page).click()
  const panel = guide(page)
  await expect(panel.getByRole('alert')).toBeVisible()
  await panel.getByRole('button', { name: 'Повторить' }).click()
  await expect(panel.getByRole('radio')).toHaveCount(2)
  await expect(panel.getByRole('radio', { name: 'Играть правой под бас' })).toHaveCount(0)
  await trigger(page).click()
  await trigger(page).click()
  await expect(panel).toContainText('Менуэты для первого занятия пока недоступны')
  await expect(panel.getByRole('button', { name: 'Открыть ноты' })).toHaveCount(0)
  expect(attempts).toBe(3)
})
