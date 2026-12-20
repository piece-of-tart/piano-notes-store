import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import { instrument, peak } from './audio'
import { orderedEditions } from './score-requests'

test('Детские сцены · свои заголовки остаются в статье, открываются обе версии', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 760 })
  await instrument(page)
  const files: string[] = []
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/full.json')) files.push(new URL(req.url()).pathname)
    if (req.method() !== 'GET' || req.url().includes(encodeURIComponent('Фонарик'))) writes.push(req.url())
  })
  await page.goto('/journal')
  await page.getByRole('button', { name: 'Практика' }).click()
  await page.getByRole('link', { name: /Сначала музыка/ }).click()
  await expect(page).toHaveURL('/journal/schumann')
  const article = page.getByRole('article')
  await expect(article.getByRole('img', { name: /Бумажный театр/ })).toHaveJSProperty('naturalWidth', 1200)
  const listen = article.getByRole('region', { name: 'Две сцены' })
  await expect(article).not.toContainText(/Грёзы|чужих странах/)
  expect(files).toEqual([])
  for (const [letter, title] of [
    ['А', 'Фонарик'],
    ['Б', 'Лунный свет'],
  ]) {
    await listen.getByRole('button', { name: 'Слушать сцену ' + letter }).press('Enter')
    await expect.poll(() => peak(page), { timeout: 12000 }).toBeGreaterThan(0.001)
    await expect(listen.getByRole('button', { name: 'Остановить сцену ' + letter })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await listen.getByRole('textbox', { name: 'Ваше название сцены ' + letter }).fill(title)
    await expect(page.locator('body')).not.toContainText(/Грёзы|чужих странах/)
    await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(0)
  }
  await article.getByRole('button', { name: /Открыть названия/ }).click()
  await expect.poll(() => peak(page)).toBe(0)
  await expect(listen).toContainText('Фонарик')
  await expect(listen).toContainText('Грёзы')
  const samples = article.getByRole('region', { name: 'Сравнение на слух' })
  await expect(samples).toHaveCount(2)
  await expect(article.getByRole('region', { name: 'Ноты к статье' }).getByRole('listitem')).toHaveCount(4)
  for (const [i, n] of [130, 129].entries()) {
    const pair = samples.nth(i)
    await pair.getByRole('button', { name: 'Слушать тему · Начальный' }).click()
    await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
    await pair.getByRole('button', { name: 'Открыть ноты · Начальный' }).click()
    await expect(page).toHaveURL('/journal/schumann?score=' + demoId(n))
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible({ timeout: 15000 })
    const levels = dialog.getByRole('group', { name: 'Сложность аранжировки' })
    await expect(levels.getByRole('button', { name: 'Начальный' })).toHaveAccessibleDescription(
      'Учебная · целиком',
    )
    await expect(levels.getByRole('button', { name: 'Средний' })).toHaveAccessibleDescription(
      'Оригинал · целиком',
    )
    expect(await dialog.evaluate((el) => el.clientWidth >= el.scrollWidth)).toBe(true)
    await page.goBack()
    await expect(dialog).toHaveCount(0)
    await expect(listen).toContainText('Лунный свет')
  }
  expect(files).toEqual([34, 19, 130, 129].map((n) => '/api/media/' + demoId(n) + '/full.json'))
  expect(writes).toEqual([])
  await article.getByRole('link', { name: /Три пьесы из/ }).click()
  await expect(page).toHaveURL('/?collection=kinderszenen')
  await expect(page.getByRole('article')).toHaveCount(3)
})

test('Шуман · разбор середины и финала, без обязательного ввода ответа', async ({ page }) => {
  await instrument(page)
  await page.goto('/journal/schumann')
  await page.getByRole('button', { name: /Открыть названия/ }).click()
  const notes = page.getByRole('region', { name: 'Ноты к статье' })
  for (const [family, easy, title, bars, start, end, easyStart, easyEnd] of [
    [34, 130, 'О чужих странах', '9–14', 13333, 23333, 14545, 26366],
    [19, 129, 'Грёзы', '21–24', 88521, 110683, 90911, 111008],
  ] as const) {
    await notes.getByRole('button', { name: new RegExp('^' + title + '.*Средний') }).click()
    const dialog = page.getByRole('dialog')
    for (const n of [family, easy]) {
      if (n === easy)
        await dialog
          .getByRole('group', { name: 'Сложность аранжировки' })
          .getByRole('button', { name: 'Начальный' })
          .click()
      await expect(page).toHaveURL('/journal/schumann?score=' + demoId(n))
      await dialog.getByRole('button', { name: new RegExp('Включить повтор — такты ' + bars) }).click()
      const pos = dialog.getByLabel('Позиция', { exact: true })
      await expect(pos).toHaveAttribute('min', String(n === easy ? easyStart : start))
      await expect(pos).toHaveAttribute('max', String(n === easy ? easyEnd : end))
      await expect.poll(() => peak(page), { timeout: 10000 }).toBeGreaterThan(0.001)
      if (n === 19) await expect(dialog.getByRole('img', { name: 'Страница 2 из 2' })).toBeVisible()
    }
    await dialog.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
})

test('Шуман · без записей можно прочитать статью, после ошибки можно вернуть сравнение', async ({ page }) => {
  await page.route(orderedEditions, (route) => route.abort(), { times: 1 })
  await page.goto('/journal/schumann')
  await expect(page.getByRole('button', { name: 'Загрузить записи ещё раз' })).toBeVisible()
  await page.getByRole('button', { name: /Открыть названия/ }).click()
  await expect(page.getByRole('heading', { name: 'Подсказка от композитора' })).toBeVisible()
  await page.getByRole('button', { name: 'Загрузить ноты ещё раз' }).click()
  await expect(page.getByRole('region', { name: 'Сравнение на слух' })).toHaveCount(2)
})

test('Ноты и плеер доступны даже при ошибке загрузки разбора', async ({ page }) => {
  const guides: string[] = []
  await page.route(/\/(?:assets\/ScoreGuide-[^/]+\.js|src\/ScoreGuide\.tsx)(?:\?.*)?$/, (route) => {
    guides.push(route.request().url())
    return route.abort()
  })
  await page.goto('/?composer=schumann')
  const item = page.getByRole('article').getByRole('button', { name: 'Грёзы, соч. 15 № 7', exact: true })
  await expect(item).toBeVisible()
  expect(guides).toHaveLength(0)
  await item.click()
  const modal = page.getByRole('dialog')
  await expect(modal).toContainText('Не удалось загрузить подсказки')
  expect(new Set(guides).size).toBe(1)
  await expect(modal.getByRole('img', { name: 'Страница 1 из 2' })).toBeVisible()
  await expect(modal.getByRole('region', { name: 'MIDI-плеер' })).toBeVisible()
})
