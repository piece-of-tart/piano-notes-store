import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'

test('Ссылка · выход из карточки прерывает загрузку издания', async ({ page }) => {
  const id = demoId(1)
  const path = '**/api/scores/' + id
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(path, async (route) => {
    await hold
    await route.continue()
  })
  const started = page.waitForRequest(path)
  await page.goto('/?score=' + id)
  const request = await started
  await Promise.all([
    page.waitForEvent('requestfailed', { predicate: (failed) => failed === request, timeout: 5000 }),
    page.keyboard.press('Escape').finally(release),
  ])
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Ссылка на ноты' })).toHaveCount(0)
})
