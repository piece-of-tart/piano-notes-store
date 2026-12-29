import { expect, test, type Locator } from '@playwright/test'
import { demoId } from '../src/collections'

async function expectFitted(view: Locator) {
  await expect
    .poll(() =>
      view.evaluate((box) => {
        const sheet = box.querySelector('canvas')
        return (
          !!sheet && Math.abs(sheet.clientWidth - box.clientWidth) <= 1 && box.scrollWidth === box.clientWidth
        )
      }),
    )
    .toBe(true)
}

test('По ширине · удержать место при повороте, листать вручную и вернуться к обычному масштабу', async ({
  page,
}) => {
  await page.setViewportSize({ width: 740, height: 375 })
  const id = demoId(103)
  let downloads = 0
  let tracks = 0
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/download/' + id + '/pdf') downloads++
    if (path.endsWith('/full.json')) tracks++
  })
  await page.goto('/?score=' + id)
  const reader = page.getByRole('region', { name: 'Просмотр нот' })
  const button = (name: string) => reader.getByRole('button', { name, exact: true })
  const view = reader.getByRole('group', { name: 'Страница нот' })
  const sheet = (n: number) => view.getByRole('img', { name: 'Страница ' + n + ' из 4' })
  const width = button('Показать ноты по ширине')
  const whole = button('Показать весь лист')
  const follow = button('Листать за музыкой')
  await expect(sheet(1)).toBeVisible({ timeout: 15_000 })
  await expect(width).toHaveCount(0)
  await button('Ноты на весь экран').click()
  await expect(sheet(1)).toBeVisible()
  await width.press('Enter')
  await expectFitted(view)
  await expect(whole).toBeFocused()
  await button('Запомнить страницу').click()
  await button('Следующая страница').click()
  await expect(sheet(2)).toBeVisible()
  await expectFitted(view)
  await expect(follow).toHaveAttribute('aria-pressed', 'false')
  const progress = () => view.evaluate((box) => box.scrollTop / (box.scrollHeight - box.clientHeight))
  await view.evaluate((box) => {
    box.scrollTop = (box.scrollHeight - box.clientHeight) * 0.73
    return new Promise<void>((done) => requestAnimationFrame(() => done()))
  })
  await expect.poll(progress).toBeCloseTo(0.73, 2)

  // In portrait the whole page fits. The hidden scroll position should
  // survive this intermediate resize, even when the new height differs.
  await page.setViewportSize({ width: 320, height: 780 })
  await expectFitted(view)
  expect(await view.evaluate((el) => el.scrollHeight === el.clientHeight)).toBe(true)
  expect(await reader.locator('.reader-tools').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.setViewportSize({ width: 844, height: 390 })
  await expectFitted(view)
  await expect.poll(progress).toBeCloseTo(0.73, 2)
  await expect(sheet(2)).toBeVisible()
  await button('Увеличить масштаб').click()
  await expect.poll(() => view.evaluate((el) => el.scrollWidth / el.clientWidth)).toBeCloseTo(1.25, 2)
  await button('Вернуть масштаб по ширине').click()
  await expectFitted(view)
  await view.press('ArrowRight')
  await expect(sheet(3)).toBeVisible()
  await expect(view).toHaveJSProperty('scrollTop', 0)
  await view.press('PageUp')
  await expect(sheet(2)).toBeVisible()
  await follow.click()
  await expect(sheet(1)).toBeVisible()
  await expectFitted(view)
  await whole.click()
  await expect.poll(() => view.evaluate((el) => el.scrollHeight === el.clientHeight)).toBe(true)
  await button('Увеличить масштаб').click()
  await expect(button('Показать страницу целиком')).toHaveText('125%')
  await button('Показать страницу целиком').click()
  await expect(width).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button('Ноты на весь экран')).toBeFocused()
  await expect(button('Показать страницу целиком')).toHaveText('100%')
  expect([downloads, tracks]).toEqual([1, 0])
})

test('По ширине · увеличение тактов и подсветка дуэта работают независимо от масштаба листа', async ({
  page,
}) => {
  await page.setViewportSize({ width: 740, height: 375 })
  await page.goto('/?score=' + demoId(106))
  const reader = page.getByRole('region', { name: 'Просмотр нот' })
  const button = (name: string) => reader.getByRole('button', { name, exact: true })
  const view = reader.getByRole('group', { name: 'Страница нот' })
  await button('Ноты на весь экран').click()
  await button('Показать ноты по ширине').click()
  await expectFitted(view)
  await reader.getByLabel('Такты дуэта').selectOption('5')
  await button('Увеличить такты 5–8').click()
  await expect(view.getByRole('img', { name: 'Такты 5–8 · страница 1' })).toBeVisible()
  await expect(button('Показать весь лист')).toHaveCount(0)
  await button('Сыграть правой под бас').click()
  await expect(reader.getByRole('group', { name: 'Дуэт · такты 5–8' })).toContainText('Слушайте обе руки')
  await button('Приостановить дуэт').click()
  await expect(reader.locator('.phrase-overlay [data-bar]')).toHaveAttribute('data-bar', '5')
  await button('Вернуться к полной странице').click()
  await expect(view.getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible()
  await expectFitted(view)
  await expect(button('Продолжить дуэт')).toBeVisible()
  await expect(button('Показать весь лист')).toBeVisible()
})
