import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'

const start = (page: Page) => page.getByRole('button', { name: 'Чтение с листа', exact: true })
const reading = (page: Page) => page.getByRole('dialog', { name: 'Чтение с листа', exact: true })

function requests(page: Page) {
  const full: string[] = []
  const pdf: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.endsWith('/full.json')) full.push(path)
    if (path.endsWith('/pdf')) pdf.push(path)
  })
  return { full, pdf }
}

test('С листа · молча прочитать 5–8 и явно сверить левую партию с дуэтом', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  const id = demoId(123)
  const key = practiceKey('guest', id)
  const prior = JSON.stringify({ start: 13000, end: 16600, hand: 'left', speed: 1, updatedAt: 12345 })
  await page.addInitScript(({ key, prior }) => localStorage.setItem(key, prior), { key, prior })
  const saved = () => page.evaluate((k) => localStorage.getItem(k), key)
  const { full, pdf } = requests(page)
  await page.goto('/?score=' + id)
  await start(page).press('Enter')
  const view = reading(page)
  await expect(view.getByRole('img', { name: 'Такты 1–4 · страница 1' })).toBeVisible()
  await expect(view.getByRole('group', { name: 'Такты для чтения' }).getByRole('button')).toHaveCount(2)
  await view.getByRole('button', { name: 'Такты 5–8' }).press('Enter')
  await view.getByLabel('Какой рукой играю').selectOption({ label: 'Левой рукой' })
  const bars = view.getByRole('img', { name: 'Такты 5–8 · страница 1' })
  await expect(bars).toBeVisible()
  await expect(view.locator('[data-bar]')).toHaveCount(0)
  await expect(view.getByRole('timer')).toHaveCount(0)
  const compare = view.getByRole('button', { name: 'Свериться в дуэте' })
  const checkContrast = async () => {
    await expect(compare).toBeEnabled()
    const { color, backgroundColor } = await compare.evaluate((button) => {
      const style = getComputedStyle(button)
      return { color: style.color, backgroundColor: style.backgroundColor }
    })
    expect(color).not.toEqual(backgroundColor)
  }
  await checkContrast()
  expect(await view.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await page.setViewportSize({ width: 740, height: 375 })
  await expect.poll(async () => (await bars.boundingBox())?.width).toBeGreaterThan(400)
  await checkContrast()
  expect(await saved()).toBe(prior)
  // One signed URL lookup and one download, shared with the regular reader.
  const expectedPDF = ['/api/media/' + id + '/pdf', '/api/download/' + id + '/pdf']
  expect(pdf).toEqual(expectedPDF)
  expect(full).toEqual([])
  await compare.click()
  const duet = page.getByRole('group', { name: 'Дуэт · такты 5–8' })
  await expect(duet).toContainText('Слушайте обе руки')
  await duet.getByRole('button', { name: 'Приостановить дуэт' }).click()
  await expect(duet.getByRole('button', { name: 'Играть правой рукой' })).toBeVisible()
  await expect(page.locator('.phrase-overlay [data-bar]')).toBeVisible()
  await page.keyboard.press('Escape')
  const slider = page.getByLabel('Позиция')
  await expect(slider).toHaveAttribute('min', '6000')
  await expect(slider).toHaveAttribute('max', '12000')
  await expect(page.getByLabel('Скорость')).toHaveValue('0.5')
  expect(full).toEqual(['/api/media/' + id + '/full.json'])
  expect(pdf).toEqual(expectedPDF)
  expect(await saved()).toBe(prior)
})

test('С листа · переходы между менуэтами занимают один шаг истории и не запускают звук', async ({ page }) => {
  const { full } = requests(page)
  const first = demoId(106)
  const key = practiceKey('guest', first)
  const prior = JSON.stringify({ start: 0, end: 5143, hand: 'right', speed: 0.75 })
  await page.addInitScript(({ key, prior }) => localStorage.setItem(key, prior), { key, prior })
  await page.goto('/?score=' + first)
  const original = page.url()
  await start(page).click()
  const view = reading(page)
  for (const n of [123, 107, 124, 108]) {
    await expect(view.getByRole('img', { name: 'Такты 1–4 · страница 1' })).toBeVisible()
    await view.getByRole('button', { name: 'Другая пьеса' }).click()
    await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(n) && !url.hash)
    await expect(view).toBeVisible()
  }
  await page.goBack()
  await expect(page).toHaveURL(original)
  await expect(start(page)).toBeVisible()
  await expect(view).toHaveCount(0)
  expect(full).toEqual([])
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(prior)
  await start(page).press('Enter')
  await page.keyboard.press('Escape')
  await expect(start(page)).toBeFocused()
  await start(page).click()
  await view.getByRole('button', { name: 'Другая пьеса' }).click()
  await view.getByRole('button', { name: 'Выйти из чтения с листа' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Закрыть', exact: true }).click()
  await expect(page).toHaveURL(original)
  expect(full).toEqual([])
})

test('С листа · ссылка ученика и издания без разметки остаются в стандартном режиме', async ({ page }) => {
  const { full } = requests(page)
  const id = demoId(106)
  const hash = '#exercise=1.' + id + '.5143.10286.50.left'
  await page.goto('/?score=' + id + hash)
  await expect(page.getByRole('button', { name: 'Попробовать упражнение' })).toBeVisible()
  await expect(start(page)).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe(hash)
  await page.goto('/?score=' + demoId(125))
  await expect(page.getByRole('group', { name: 'Какую партию слушать' })).toBeVisible()
  await expect(start(page)).toHaveCount(0)
  expect(full).toEqual([])
})
