import { test, expect } from '@playwright/test'
import { demoId } from '../src/collections'
import { instrument, peak } from './audio'

for (const [edition, sheet, pages, start] of [
  [120, 3, 4, 81600],
  [121, 6, 16, 97612],
  [122, 4, 4, 61071],
]) {
  test('Слушать с выбранной страницы · ' + edition, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
    await instrument(page)
    await page.goto('/?score=' + demoId(edition))
    const reader = page.getByRole('region', { name: 'Просмотр нот' })
    const inline = page.getByRole('region', { name: 'MIDI-плеер' })
    const hands = page.getByRole('group', { name: 'Какую партию слушать' })
    await expect(hands).toHaveCount(edition === 121 ? 0 : 1)
    const follow = reader.getByRole('button', { name: 'Листать за музыкой' })
    const play = reader.getByRole('button', { name: 'Слушать со страницы ' + sheet })
    await expect(follow).toHaveAttribute('aria-pressed', 'true')
    if (edition === 121) await reader.getByRole('button', { name: 'Ноты на весь экран' }).click()
    await reader.getByLabel('Перейти на страницу').selectOption(String(sheet))
    const printed = reader.getByRole('img', { name: 'Страница ' + sheet + ' из ' + pages, exact: true })
    await expect(printed).toBeVisible()
    await expect(follow).toHaveAttribute('aria-pressed', 'false')
    await expect(play).toBeVisible()
    expect(await reader.locator('.reader-sync').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await play.click()
    await expect(follow).toHaveAttribute('aria-pressed', 'true')
    await expect(play).toHaveCount(0)
    await expect.poll(() => peak(page), { timeout: 15000 }).toBeGreaterThan(0.001)
    const controls = edition === 121 ? reader : inline
    await controls.getByRole('button', { name: /Пауза —/ }).click()
    await expect(printed).toBeVisible()
    if (edition === 121) await page.keyboard.press('Escape')
    const position = Number(await inline.getByLabel('Позиция', { exact: true }).inputValue())
    expect(position).toBeGreaterThanOrEqual(start)
    expect(position).toBeLessThan(start + 5000)
    if (edition !== 121) {
      await hands.getByRole('button', { name: 'Левая' }).click()
      await expect(hands.getByRole('button', { name: 'Левая' })).toHaveAttribute('aria-pressed', 'true')
      await inline.getByRole('button', { name: /Слушать —/ }).click()
      await expect.poll(() => peak(page), { timeout: 10000 }).toBeGreaterThan(0.001)
    }
  })
}

test('Переход к повтору второй страницы сохраняет партию в полноэкранной читалке', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  await instrument(page)
  await page.goto('/?score=' + demoId(120))
  const reader = page.getByRole('region', { name: 'Просмотр нот' })
  await reader.getByRole('button', { name: 'Ноты на весь экран' }).click()
  const left = reader.getByRole('button', { name: 'Левая', exact: true })
  await left.click()
  await reader.getByLabel('Перейти на страницу').selectOption('2')
  const visit = reader.getByRole('combobox', { name: 'Место в записи для страницы 2' })
  await expect(visit).toHaveValue('0')
  await visit.selectOption('1')
  await expect(visit).toHaveValue('1')
  expect(await reader.locator('.reader-sync').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await reader.getByRole('button', { name: 'Слушать со страницы 2' }).click()
  await expect(left).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => peak(page), { timeout: 15000 }).toBeGreaterThan(0.001)
  await reader.getByRole('button', { name: /Пауза —/ }).click()
  await expect(reader.getByRole('img', { name: 'Страница 2 из 4' })).toBeVisible()
  await page.keyboard.press('Escape')
  const position = Number(
    await page
      .getByRole('region', { name: 'MIDI-плеер' })
      .getByLabel('Позиция', { exact: true })
      .inputValue(),
  )
  expect(position).toBeGreaterThanOrEqual(38400)
  expect(position).toBeLessThan(43000)
})
