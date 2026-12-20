import { expect, test } from '@playwright/test'

test('Галерея · старые ссылки и настройки, поиск, вид каталога и просмотр нот', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pianoforma.design', 'nocturne'))
  for (const path of ['/', '/?design=desk']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Ноты для фортепиано' })).toBeVisible()
    await expect(page.getByLabel('Оформление')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Сетка' })).toHaveAttribute('aria-pressed', 'true')
  }
  const scores = page.getByRole('article')
  await page.getByRole('searchbox').fill('Лунная дорожка')
  await expect(scores).toHaveCount(1)
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  await expect(scores).toHaveCount(1)
  await scores.getByRole('button', { name: /Слушать/ }).click()
  await expect(page.getByLabel('Позиция')).toBeEnabled()
  await page.getByRole('button', { name: 'Сетка' }).click()
  await expect(scores.getByRole('button', { name: /Пауза/ })).toBeVisible()
  await scores.getByRole('button', { name: 'Лунная дорожка', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: /Пауза/ })).toBeVisible()
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(1)
  await expect
    .poll(() => dialog.getByRole('img').evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
  await dialog.getByRole('button', { name: 'Увеличить ноты' }).click()
  await expect(dialog.getByRole('button', { name: 'Свернуть ноты' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(0)
  await expect(page.getByRole('searchbox')).toHaveValue('Лунная дорожка')
})

test('Галерея · компактный экран и клавиатура', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/')
  await expect(page.getByRole('article').first()).toBeVisible()
  for (const name of ['Список', 'Сетка']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true)
  }
  await page.getByRole('searchbox').focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Найти', exact: true })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('searchbox')).toBeFocused()
})
