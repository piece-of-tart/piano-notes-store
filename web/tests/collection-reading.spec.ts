import { expect, test, type Page } from '@playwright/test'

const reading = (page: Page) => page.getByRole('link', { name: /^Разбор в журнале/ })
const level = (page: Page) => page.getByLabel('Сложность', { exact: true })

test('Сборник · одна ссылка указывает конкретную пьесу и учитывает смену уровня', async ({ page }) => {
  await page.goto('/?collection=peer-gynt')
  const link = reading(page)
  await expect(link).toHaveAttribute('href', '/journal/grieg')
  await expect(link).toContainText('«В пещере горного короля»')
  await expect(link).not.toContainText('Смерть Озе')
  await level(page).selectOption('2')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('Смерть Озе')
  await expect(link).toHaveCount(0)
  await level(page).selectOption('3')
  await expect(link).toHaveAttribute('href', '/journal/grieg')
  await link.press('Enter')
  await expect(page).toHaveURL('/journal/grieg')
  await expect(page.getByRole('heading', { name: 'Григ в трёх уровнях сложности' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Вернуться к нотам/ })).toHaveCount(0)
  await page.goBack()
  await expect(level(page)).toHaveValue('3')
  await expect(link).toContainText('«В пещере горного короля»')
})

test('Сборник · два менуэта из семи, ссылка целиком видна от телефона до широкого экрана', async ({
  page,
}) => {
  await page.goto('/?collection=dance-steps')
  const link = reading(page)
  await expect(link).toHaveAttribute('href', '/journal/petzold')
  await expect(link).toContainText('2 из 7 пьес')
  await expect(page.getByRole('article')).toHaveCount(7)
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 780 })
    await expect(link).toBeVisible()
    expect(
      await link.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return (
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          rect.height >= 44 &&
          el.scrollWidth <= el.clientWidth &&
          el.scrollHeight <= el.clientHeight
        )
      }),
    ).toBe(true)
  }
  await link.click()
  await expect(page).toHaveURL('/journal/petzold')
})

test('Сборник · при нескольких материалах приоритет у практики, без неё ссылка скрыта', async ({ page }) => {
  await page.goto('/?collection=kinderszenen')
  await expect(reading(page)).toHaveAttribute('href', '/journal/schumann')
  await expect(reading(page)).toContainText('2 из 3 пьес')
  await page.goto('/?collection=wtc')
  await expect(page.getByRole('article').filter({ hasText: 'BWV 847' })).toHaveCount(1)
  await expect(reading(page)).toHaveCount(0)
})
