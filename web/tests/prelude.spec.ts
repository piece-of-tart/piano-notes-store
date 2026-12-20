import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'
import { instrument, peak } from './audio'

const title = 'Прелюдия ми минор, соч. 28 № 4'
const first = demoId(128)
const second = demoId(16)

test('Шопен · из журнала к басу и трём шагам урока без автозапуска', async ({ page, isMobile }) => {
  await instrument(page)
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/')
  const shelf = page.getByRole('region', { name: 'Из журнала' })
  await shelf.getByRole('link', { name: /Четыре шага вниз/ }).click()
  await expect(page).toHaveURL('/journal/chopin')
  await expect
    .poll(() =>
      page.getByRole('img', { name: /листа гинкго/ }).evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1200)
  const guide = page.getByRole('list', { name: 'Нижний голос по тактам' })
  await expect(guide.getByRole('listitem')).toHaveCount(4)
  const active = guide.locator('[aria-current=step]')
  await expect(active).toHaveCount(0)
  const button = (name: string) => page.getByRole('button', { name })
  await button('Слушать тему · Начальный').click()
  await expect(active).toContainText('Соль')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await expect(active).toContainText('Фа♯', { timeout: 7500 })
  await button('Слушать тему · Средний').click()
  await expect(active).toContainText('Соль')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  const open = page.getByRole('link', { name: 'Открыть план из трёх шагов' })
  await expect(open).toHaveAttribute(
    'href',
    '/journal/chopin?score=' +
      first +
      '#lesson=1.' +
      first +
      '.1154.19615.75.left~1154.19615.75.right~1154.19615.100.both',
  )
  await open.click()
  const plan = page.getByRole('region', { name: 'План урока' })
  await expect(plan.getByRole('group', { name: 'Выбрать шаг' }).getByRole('button')).toHaveCount(3)
  await expect.poll(() => peak(page)).toBe(0)
  await expect(page.getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible()
  await plan.getByRole('button', { name: 'Слушать шаг 1' }).click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await expect(
    page.getByRole('group', { name: 'Какую партию слушать' }).getByRole('button', { name: 'Левая' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL('/journal/chopin')
  await expect(open).toBeVisible()
  await expect(active).toHaveCount(0)
  expect(await page.evaluate((k) => localStorage.getItem(k), practiceKey('guest', first))).toBeNull()
})

test('Шопен · 49 клавиш, целая пьеса, два PDF и точные границы ускорения', async ({ page }) => {
  await instrument(page)
  const pdf: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/download/') && path.endsWith('/pdf')) pdf.push(path)
  })
  await page.goto('/?composer=chopin&keys=36-84&complete=true&arranged=true')
  const item = page.getByRole('article')
  await expect(item).toHaveCount(1)
  await expect(item).toContainText('Начальный')
  await item.getByRole('button', { name: title, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: title })
  for (const [id, meter, start, end] of [
    [first, '4/4', 70385, 83242],
    [second, '2/2', 65357, 78214],
  ] as const) {
    if (id === second)
      await dialog
        .getByRole('group', { name: 'Сложность аранжировки' })
        .getByRole('button', { name: /Средний/ })
        .click()
    await expect(page).toHaveURL((url) => url.searchParams.get('score') === id)
    const guide = dialog.getByRole('region', { name: 'Что разучим' })
    await expect(guide).toContainText(meter)
    await expect(dialog.getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible({ timeout: 15000 })
    await expect(guide.getByRole('group', { name: 'Разбор пьесы' }).getByRole('button')).toHaveCount(2)
    if (id === second) await expect(guide).toContainText('нижнему нотному стану')
    await guide.getByRole('button', { name: /Включить повтор — такты 16–18/ }).click()
    const pos = dialog.getByLabel('Позиция', { exact: true })
    await expect(pos).toHaveAttribute('min', String(start))
    await expect(pos).toHaveAttribute('max', String(end))
    await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  }
  expect(pdf).toEqual([first, second].map((id) => '/api/download/' + id + '/pdf'))
})
