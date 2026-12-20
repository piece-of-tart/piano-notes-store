import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'
import { instrument, peak } from './audio'

const group = (p: Page) => p.getByRole('group', { name: 'Дуэт · такты 1–4' })
const second = (p: Page) => p.getByRole('group', { name: 'Дуэт · такты 5–8' })
const picker = (p: Page) => p.getByRole('combobox', { name: 'Такты дуэта' })
const hand = (p: Page, name: string) =>
  p.getByRole('group', { name: 'Какую партию слушать' }).getByRole('button', { name, exact: true })
const sheet = (p: Page) => p.getByRole('img', { name: 'Страница 1 из 1' })

test('Дуэт · сначала обе партии, затем бас, пауза и повтор с образцом на полном экране', async ({ page }) => {
  const id = demoId(106)
  const key = practiceKey('guest', id)
  const prior = JSON.stringify({ start: 20000, end: 23500, speed: 1, hand: 'right' })
  await page.addInitScript(({ key, prior }) => localStorage.setItem(key, prior), { key, prior })
  await instrument(page)
  let loads = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/full.json')) loads++
  })
  await page.goto('/?score=' + id)
  await expect(sheet(page)).toBeVisible({ timeout: 15000 })
  const duet = group(page)
  const press = (name: string) => duet.getByRole('button', { name, exact: true }).click()
  expect(loads).toBe(0)
  await press('Сыграть правой под бас')
  await expect(duet).toContainText('Слушайте обе руки')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await press('Приостановить дуэт')
  await expect.poll(() => peak(page)).toBeLessThan(0.0001)
  await expect(hand(page, 'Обе руки')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Скорость')).toHaveValue('0.5')
  const slider = page.getByLabel('Позиция')
  await expect(slider).toHaveAttribute('max', '5143')
  await slider.fill('3950')
  await expect(duet.locator('i[data-now=true]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Ноты на весь экран' }).click()
  await expect(sheet(page)).toBeVisible()
  await press('Продолжить дуэт')
  await expect(duet).toContainText('Приготовьтесь')
  await expect(duet).toContainText('Играйте правой', { timeout: 8000 })
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await press('Приостановить дуэт')
  await page.keyboard.press('Escape')
  await expect(hand(page, 'Левая')).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Скорость').selectOption('0.75')
  await press('Продолжить дуэт')
  await expect(duet).toContainText('Играйте правой')
  await press('Снова с образцом')
  await expect(duet).toContainText('Слушайте обе руки')
  await expect(page.getByLabel('Скорость')).toHaveValue('0.75')
  await expect(hand(page, 'Обе руки')).toHaveAttribute('aria-pressed', 'true')
  await press('Завершить дуэт')
  await expect(page.getByLabel('Скорость')).toHaveValue('1')
  await expect(page.getByRole('dialog').getByText('Продолжить занятие')).toBeVisible()
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(prior)
  expect(loads).toBe(1)
})

test('Дуэт · вступить левой, поделиться сопровождением и сохранить его только по кнопке', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  const id = demoId(107)
  const key = practiceKey('guest', id)
  await page.goto('/?score=' + id)
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  const duet = group(page)
  await duet.getByRole('button', { name: 'Играть левой рукой' }).press('Enter')
  await duet.getByRole('button', { name: 'Сыграть левой под мелодию' }).press('Enter')
  await expect(duet).toContainText('Слушайте обе руки')
  await duet.getByRole('button', { name: 'Приостановить дуэт' }).click()
  await page.getByRole('button', { name: 'Скопировать упражнение' }).click()
  await expect(page.getByLabel('Ссылка на упражнение')).toHaveValue(/\.0\.5143\.50\.right$/)
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull()
  await page.getByLabel('Позиция').fill('4999')
  await duet.getByRole('button', { name: 'Продолжить дуэт' }).click()
  await expect(duet).toContainText('Играйте левой')
  await expect(hand(page, 'Правая')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Сохранить для занятия' }).click()
  await expect(duet).toHaveCount(0)
  await expect
    .poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key))
    .toMatchObject({ start: 0, end: 5143, speed: 0.5, hand: 'right' })
  await expect(page.getByRole('button', { name: 'Выйти из повтора' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveJSProperty('scrollLeft', 0)
})

test('Дуэт · второй фрагмент, смена рук на паузе, ссылка и сохранение аккомпанемента', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  const id = demoId(106)
  const key = practiceKey('guest', id)
  await page.goto('/?score=' + id)
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  await picker(page).focus()
  await picker(page).press('ArrowDown')
  const duet = second(page)
  const press = (name: string) => duet.getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Увеличить такты 5–8' }).click()
  await expect(page.getByRole('img', { name: 'Такты 5–8 · страница 1' })).toBeVisible()
  await press('Сыграть правой под бас')
  await expect(duet).toContainText('Слушайте обе руки')
  await press('Приостановить дуэт')
  await page.getByLabel('Скорость').selectOption('0.75')
  await press('Играть левой рукой')
  await expect(duet).toContainText('Пауза в дуэте')
  const slider = page.getByLabel('Позиция')
  await expect(slider).toHaveAttribute('min', '5143')
  await expect(slider).toHaveAttribute('max', '10286')
  await expect(slider).toHaveValue('5143')
  await slider.fill('9000')
  await press('Продолжить дуэт')
  await expect(duet).toContainText('Приготовьтесь')
  await expect(duet).toContainText('Играйте левой')
  await press('Приостановить дуэт')
  await expect(hand(page, 'Правая')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Скопировать упражнение' }).click()
  const url = await page.getByLabel('Ссылка на упражнение').inputValue()
  expect(url).toMatch(/\.5143\.10286\.75\.right$/)
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull()
  await page.getByRole('button', { name: 'Сохранить для занятия' }).click()
  await expect
    .poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key))
    .toMatchObject({ start: 5143, end: 10286, speed: 0.75, hand: 'right' })
  await expect(page.locator('.phrase-overlay span')).toBeVisible()
  await page.goto('/')
  await page.goto(url)
  await page.getByRole('button', { name: 'Попробовать упражнение' }).click()
  await expect(picker(page)).toHaveValue('5')
  await expect(hand(page, 'Правая')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('dialog')).toHaveJSProperty('scrollLeft', 0)
})

test('Дуэт · у Моцарта свой темп, ручная смена партии отключает автоматическую', async ({ page }) => {
  await page.goto('/?collection=first-minuets')
  await page.getByRole('button', { name: 'Менуэт фа мажор, KV 2', exact: true }).click()
  const duet = group(page)
  await duet.getByRole('button', { name: 'Сыграть правой под бас' }).click()
  await expect(duet).toContainText('Слушайте обе руки')
  await expect(page.getByLabel('Позиция')).toHaveAttribute('max', '12000')
  await expect(page.getByLabel('Скорость')).toHaveValue('0.75')
  await hand(page, 'Правая').click()
  await expect(duet).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Выйти из примера' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/?score=' + demoId(102))
  await expect(hand(page, 'Обе руки')).toBeVisible()
  await expect(duet).toHaveCount(0)
})

test('Дуэт · крупные такты во всех менуэтах, подсветка без перерисовки PDF и возврат к листу', async ({
  page,
}) => {
  await page.setViewportSize({ width: 740, height: 375 })
  let pdfs = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/pdf')) pdfs++
  })
  const highlight = page.locator('.phrase-overlay span')
  for (const [number, third] of [
    [106, 2571],
    [107, 2571],
    [108, 6000],
  ]) {
    await page.goto('/?score=' + demoId(number))
    await expect(sheet(page)).toBeVisible({ timeout: 15000 })
    await page.getByRole('button', { name: 'Ноты на весь экран' }).click()
    await expect(sheet(page)).toBeVisible()
    const before = (await sheet(page).boundingBox())!.width
    await page.getByRole('button', { name: 'Увеличить такты 1–4' }).click()
    const bars = page.getByRole('img', { name: /^Такты .* · страница 1$/ })
    await expect(bars).toBeVisible()
    await expect.poll(async () => (await bars.boundingBox())!.width).toBeGreaterThan(2 * before)
    const staffLines = () =>
      bars.evaluate((el) => {
        const c = el as HTMLCanvasElement
        const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
        // The focused image must contain both staves. Each horizontal staff line
        // traverses most of the canvas, except for the brace and outer margins.
        let lines = 0,
          streak = false
        for (let y = 0; y < c.height; y++) {
          let ink = 0
          for (let x = 0; x < c.width; x++) if (pixels[(y * c.width + x) * 4] < 180) ink++
          const line = ink > c.width * 0.75
          if (line && !streak) lines++
          streak = line
        }
        return lines
      })
    expect(await staffLines(), String(number)).toBeGreaterThanOrEqual(10)
    await group(page).getByRole('button', { name: 'Сыграть правой под бас' }).click()
    await expect(group(page)).toContainText('Слушайте обе руки')
    await group(page).getByRole('button', { name: 'Приостановить дуэт' }).click()
    await expect(highlight).toHaveAttribute('data-bar', '1')
    await page.keyboard.press('Escape')
    await expect(bars).toBeVisible()
    const slider = page.getByLabel('Позиция')
    await slider.fill(String(third - 1))
    await expect(highlight).toHaveAttribute('data-bar', '2')
    const canvas = await bars.elementHandle()
    await slider.fill(String(third))
    await expect(highlight).toHaveAttribute('data-bar', '3')
    expect(await canvas!.evaluate((el) => el.isConnected)).toBe(true)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Ноты на весь экран' }).click()
    // Both systems retain their two staves after rotating the phone. Bar 3
    // must move to the second row without restarting the passage.
    await expect.poll(staffLines).toBeGreaterThanOrEqual(20)
    await expect(highlight).toHaveAttribute('data-bar', '3')
    const box = (await bars.boundingBox())!
    expect((await highlight.boundingBox())!.y).toBeGreaterThan(box.y + box.height / 2)
    await picker(page).selectOption('5')
    await expect(second(page)).toContainText('Пауза в дуэте')
    await expect(page.getByRole('img', { name: 'Такты 5–8 · страница 1' })).toBeVisible()
    await expect.poll(staffLines).toBeGreaterThanOrEqual(20)
    await expect(highlight).toHaveAttribute('data-bar', '5')
    await page.keyboard.press('Escape')
    await slider.fill(String(number === 108 ? 18000 : 7714))
    await expect(highlight).toHaveAttribute('data-bar', '7')
    await picker(page).selectOption({ label: '3–6 · Связать фразы' })
    await expect(page.getByRole('img', { name: 'Такты 3–6 · страница 1' })).toBeVisible()
    await expect(slider).toHaveAttribute('min', String(third))
    await expect(slider).toHaveAttribute('max', number === 108 ? '18000' : '7714')
    const fifth = number === 108 ? 12000 : 5143
    await slider.fill(String(fifth - 1))
    await expect(highlight).toHaveAttribute('data-bar', '4')
    await slider.fill(String(fifth))
    await expect(highlight).toHaveAttribute('data-bar', '5')
    await picker(page).selectOption('1')
    await slider.fill(String(third))
    await page.setViewportSize({ width: 740, height: 375 })
    await page.getByRole('button', { name: 'Вернуться к полной странице' }).click()
    await expect(sheet(page)).toBeVisible()
    await expect(highlight).toHaveCount(0)
    await expect(slider).toHaveValue(String(third))
  }
  expect(pdfs).toBe(3)
})
