import { expect, test, type Locator, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import type { Schema } from '../src/shared'
import { instrument, peak } from './audio'
import { orderedEditions } from './score-requests'

const links = (page: Page) => page.getByRole('dialog').getByRole('region', { name: 'В журнале' })
const back = (page: Page) => page.getByRole('button', { name: /^Вернуться к нотам ·/ })
const reader = (page: Page) => page.getByRole('region', { name: 'Просмотр нот' })
const notes = (page: Page) => page.getByRole('region', { name: 'Ноты к статье' })

async function expectNativeClick(link: Locator) {
  // Observe the event after React, then cancel browser navigation in the test.
  const native = await link.evaluate((el) => {
    let allowed = false
    document.addEventListener(
      'click',
      (event) => {
        allowed = !event.defaultPrevented
        event.preventDefault()
      },
      { once: true },
    )
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    return allowed
  })
  expect(native).toBe(true)
}

test('Из нот в журнал · сохраняются уровень, страница, фильтры и фокус, музыка останавливается', async ({
  page,
}) => {
  await instrument(page)
  await page.goto('/?genre=horror&arranged=true&view=list')
  const title = 'В пещере горного короля'
  const piece = page.getByRole('article').getByRole('button', { name: title, exact: true })
  await expect(piece).toBeVisible()
  const catalog = page.url()
  await piece.click()
  await expect(links(page).getByRole('link', { name: /Три партитуры/ })).toBeVisible()
  const variants = page.getByRole('group', { name: 'Сложность аранжировки' })
  const medium = variants.getByRole('button', { name: 'Средний' })
  await medium.click()
  await expect(medium).toHaveAttribute('aria-pressed', 'true')
  await expect(links(page).getByRole('link', { name: /Три партитуры/ })).toHaveCount(0)
  const story = links(page).getByRole('link', { name: /Григ в трёх уровнях/ })
  await expect(story).toHaveAttribute('href', '/journal/grieg')
  const score = page.url()
  expect(new URL(score).searchParams.get('score')).toBe(demoId(103))
  const third = reader(page).getByRole('img', { name: 'Страница 3 из 4' })
  await reader(page).getByLabel('Перейти на страницу').selectOption({ label: '3' })
  await expect(third).toBeVisible()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Слушать — ' + title })
    .click()
  await expect.poll(() => peak(page), { timeout: 12000 }).toBeGreaterThan(0.001)
  await story.press('Enter')
  await expect(page).toHaveURL('/journal/grieg')
  await expect(page.getByRole('article')).toBeFocused()
  await expect.poll(() => peak(page)).toBe(0)
  await expect(back(page)).toHaveAccessibleName('Вернуться к нотам · Средний')
  await notes(page)
    .getByRole('button', { name: /^Слушать —/ })
    .first()
    .click()
  await expect.poll(() => peak(page), { timeout: 12000 }).toBeGreaterThan(0.001)
  await back(page).press('Enter')
  await expect(page).toHaveURL(score)
  await expect.poll(() => peak(page)).toBe(0)
  await expect(medium).toHaveAttribute('aria-pressed', 'true')
  await expect(third).toBeVisible({ timeout: 15000 })
  await expect(reader(page)).toBeFocused()
  await page.goForward()
  await expect(page).toHaveURL('/journal/grieg')
  await expect(back(page)).toBeVisible()
  await page.goBack()
  await expect(third).toBeVisible({ timeout: 15000 })
  await expect(reader(page)).toBeFocused()
  await page.keyboard.press('PageDown')
  await expect(reader(page).getByRole('img', { name: 'Страница 4 из 4' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(catalog)
  await expect(piece).toBeVisible()
})

test('Шуман · подсказка о возврате не раскрывает ответ, переход к нотам не добавляет шаг назад', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 })
  const score = '/?score=' + demoId(129)
  await page.goto(score)
  const story = links(page).getByRole('link', { name: /Сначала музыка/ })
  await expect(story).toHaveAttribute('href', '/journal/schumann')
  await expect(links(page).getByRole('link')).toHaveCount(1)
  await expectNativeClick(story)
  await expect(page).toHaveURL(score)
  await story.click()
  await expect(page).toHaveURL('/journal/schumann')
  await expect(back(page)).toHaveAccessibleName('Вернуться к нотам · Начальный')
  await expect(page.getByRole('article')).not.toContainText(/Грёзы|чужих странах/)
  await expect(notes(page)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('button', { name: /Открыть названия/ }).click()
  const jump = page.getByRole('link', { name: 'К нотам и записям' })
  await expect(jump).toHaveAttribute('href', '#notes')
  await expectNativeClick(jump)
  await jump.click()
  await expect(page.locator('#notes')).toBeFocused()
  await expect(notes(page)).toContainText('Грёзы')
  await back(page).click()
  await expect(page).toHaveURL(score)
  await expect(reader(page)).toBeFocused()
  await expect(reader(page).getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible({ timeout: 15000 })
})

test('Прямая ссылка, соседняя статья и недоступное издание не дают ложного возврата', async ({ page }) => {
  await page.goto('/journal/grieg')
  const middle = notes(page).getByRole('button', { name: /Эдвард Григ · Средний/ })
  await expect(middle).toBeVisible()
  await expect(back(page)).toHaveCount(0)
  await middle.click()
  const other = links(page).getByRole('link', { name: 'Кто за дверью?' })
  await expect(other).toHaveAttribute('href', '/journal/door')
  await expect(links(page).getByRole('link')).toHaveCount(1)
  await page.route(orderedEditions, async (route) => {
    const response = await route.fetch()
    const data: Schema['Catalog'] = await response.json()
    data.items = data.items.filter((item) => item.id !== demoId(103))
    await route.fulfill({ response, json: data })
  })
  await other.click()
  await expect(page).toHaveURL('/journal/door')
  await expect(notes(page).getByRole('listitem')).toHaveCount(2)
  await expect(back(page)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL('/journal/grieg?score=' + demoId(103))
  await expect(reader(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL('/journal/grieg')
  await expect(back(page)).toHaveCount(0)
})
