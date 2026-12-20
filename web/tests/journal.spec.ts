import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import { instrument, peak } from './audio'

test('Полка доступна без загрузки журнала, после ошибки открывается выбранная статья', async ({ page }) => {
  let offline = true
  let attempts = 0
  await page.route(/\/(?:assets\/Journal-[^/]+\.js|src\/journal\/Journal\.tsx)(?:\?.*)?$/, (route) => {
    attempts++
    return offline ? route.abort() : route.continue()
  })
  await page.goto('/')
  const shelf = page.getByRole('region', { name: 'Из журнала' })
  await expect(shelf.getByRole('link')).toHaveCount(4)
  expect(attempts).toBe(0)
  await shelf.getByRole('link', { name: /Кто за дверью/ }).click()
  await expect(page).toHaveTitle('Кто за дверью? — Pianoforma')
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить журнал')
  expect(attempts).toBeGreaterThan(0)
  offline = false
  await page.getByRole('button', { name: 'Обновить страницу' }).click()
  await expect(page.getByRole('heading', { name: 'Кто за дверью?' })).toBeVisible()
  await page.getByRole('link', { name: 'Музыка из кино' }).click()
  await expect(page).toHaveURL(/\/journal#films$/)
  await expect(page).toHaveTitle('Журнал — Pianoforma')
  const films = page.getByRole('region', { name: 'Где я это слышал?' })
  await expect(films).toBeInViewport()
  await expect(films).toBeFocused()
})

test('Регтайм · три пробы ведут к своим нотам, а «Кто за дверью?» открывает журнал', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/journal')
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Кто за дверью?')
  await page.getByRole('button', { name: 'Практика', exact: true }).click()
  await page.getByRole('link', { name: /Три версии одного регтайма/ }).click()
  await expect(page).toHaveURL(/\/journal\/ragtime$/)
  const article = page.getByRole('article')
  const cover = article.getByRole('img', { name: /белых манжетах/ })
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await expect(article.getByRole('link', { name: /Henle/ })).toHaveAttribute(
    'href',
    'https://www.henle.de/en/Levels-of-Difficulty/',
  )
  const tracks = article.getByRole('region', { name: 'Ноты к статье' }).getByRole('listitem')
  await expect(tracks).toHaveCount(3)
  for (const [index, level, number] of [
    [0, 'Начальный', 104],
    [1, 'Средний', 105],
    [2, 'Сложный', 22],
  ] as const) {
    const track = tracks.nth(index)
    await expect(track).toContainText(level)
    await expect(track.getByText(/Фрагмент/)).toHaveCount(number === 22 ? 0 : 1)
    const link = article.getByRole('link', { name: 'Открыть ноты · ' + level + ' уровень' })
    const route = '/journal/ragtime?score=' + demoId(number)
    await expect(link).toHaveAttribute('href', route)
    await link.press('Enter')
    await expect(page).toHaveURL((url) => url.pathname + url.search === route)
    await expect(page.getByRole('dialog')).toContainText('Артист эстрады')
    await page.goBack()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/journal\/ragtime$/)
  }
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(0)
  expect(await article.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('Два менуэта · счёт, смена пьесы на повторе и переход к нужным нотам', async ({ page }) => {
  await instrument(page)
  await page.goto('/journal')
  await page.getByRole('button', { name: 'Практика' }).click()
  await page.getByRole('link', { name: /Два менуэта Петцольда/ }).click()
  await expect(page).toHaveURL(/\/journal\/petzold$/)
  const article = page.getByRole('article')
  await expect(article.getByRole('img', { name: /Раскрытая тетрадь/ })).toBeVisible()
  await expect(article.getByRole('link', { name: /баховское общество/ })).toHaveAttribute(
    'href',
    'https://www.bachvereniging.nl/en/bwv/bwv-114-115-anhang',
  )
  const comparison = article.getByRole('complementary', { name: 'Сравнить на слух' })
  const current = comparison.locator('.excerpt-beats [data-current=true]')
  await expect(current).toHaveCount(0)
  for (const [mode, number] of [
    ['Соль мажор', 106],
    ['Соль минор', 107],
  ] as const) {
    const full = page.waitForResponse('**/api/media/' + demoId(number) + '/full.json')
    await comparison.getByRole('button', { name: 'Повторять такты 1–8 — ' + mode }).click()
    expect((await full).ok()).toBe(true)
    await expect(comparison.locator('[aria-pressed=true]')).toHaveCount(1)
    await expect(comparison.getByRole('button', { name: 'Остановить такты 1–8 — ' + mode })).toBeVisible()
    await expect(page.getByLabel('Позиция')).toHaveAttribute('max', '10286')
    await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
    await expect(current).toHaveCount(1)
  }
  await comparison.getByRole('button', { name: 'Открыть ноты — Соль минор' }).click()
  await expect(page).toHaveURL(new RegExp('/journal/petzold[?]score=' + demoId(107)))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Выйти из примера' })).toBeVisible()
  await dialog.getByLabel('Скорость').selectOption('0.75')
  const left = dialog.getByRole('button', { name: 'Левая', exact: true })
  await left.click()
  await expect(left).toHaveAttribute('aria-pressed', 'true')
  await expect(dialog.getByLabel('Позиция')).toHaveAttribute('max', '10286')
  await expect(dialog.getByLabel('Скорость')).toHaveValue('0.75')
  await expect(dialog.getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible({ timeout: 15000 })
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await expect(current).toHaveCount(0)
  const list = article.getByRole('region', { name: 'Ноты к статье' }).getByRole('listitem')
  await expect(list).toHaveCount(3)
  await list
    .last()
    .getByRole('button', { name: /Моцарт · Начальный/ })
    .click()
  await expect(page).toHaveURL(new RegExp('/journal/petzold[?]score=' + demoId(108)))
})
