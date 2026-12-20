import { expect, test } from '@playwright/test'
import type { Schema } from '../src/shared'

test('Сначала короткие · по длительности записи, с восстановлением из ссылки', async ({ page }) => {
  await page.goto('/')
  const sorting = page.getByLabel('Сортировка')
  const response = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return url.pathname === '/api/scores' && url.searchParams.get('sort') === 'duration'
  })
  await sorting.selectOption({ label: 'Сначала короткие' })
  const result = await response
  expect(result.ok()).toBe(true)
  const { items }: Schema['Catalog'] = await result.json()
  const durations = items.map((item) => item.durationMs)
  expect(new Set(durations).size).toBeGreaterThan(1)
  expect(durations).toEqual([...durations].sort((a, b) => a - b))
  const titles = page.locator('article.score .title')
  const expected = items.map((item) => item.title)
  await expect(titles).toHaveText(expected)
  await expect(page).toHaveURL((url) => url.searchParams.get('sort') === 'duration')
  await page.reload()
  await expect(sorting).toHaveValue('duration')
  await expect(titles).toHaveText(expected)
})
