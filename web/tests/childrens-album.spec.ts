import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import type { Schema } from '../src/shared'
import { instrument, peak } from './audio'
import { orderedEditions } from './score-requests'

const story = '/journal/childrens-album'
const title = 'Где вдохнуть, где сделать шаг?'
const pieces = [
  { id: 14, number: 16, name: 'Старинная французская песенка', level: 'Начальный' },
  { id: 26, number: 1, name: 'Утренняя молитва', level: 'Начальный' },
  { id: 38, number: 5, name: 'Марш деревянных солдатиков', level: 'Средний' },
]

test('Детский альбом · у каждого упражнения свои ноты, запись и уровень', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 760 })
  await instrument(page)
  const files: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/full.json')) files.push(new URL(req.url()).pathname)
  })
  await page.goto('/journal')
  await page.getByRole('button', { name: 'Практика', exact: true }).click()
  await page.getByRole('link', { name: /Где вдохнуть/ }).press('Enter')
  await expect(page).toHaveURL(story)
  await expect(page).toHaveTitle(title + ' — Pianoforma')
  const article = page.getByRole('article')
  await expect(article.getByRole('heading', { name: title })).toBeVisible()
  await expect(article.getByRole('img', { name: /лошадка-качалка/ })).toBeVisible()
  await expect(article.getByRole('link', { name: /Письмо Чайковского/ })).toHaveAttribute(
    'href',
    'https://en.tchaikovsky-research.net/pages/Letter_1017',
  )
  const list = article.getByRole('region', { name: 'Ноты к статье' }).getByRole('listitem')
  await expect(list).toHaveCount(pieces.length)
  expect(files).toEqual([])
  for (const [index, piece] of pieces.entries()) {
    const section = article.getByRole('region', { name: '№ ' + piece.number + ' · ' + piece.name })
    const edition = section.getByRole('link', { name: 'Открыть ноты · ' + piece.level + ' уровень' })
    const route = story + '?score=' + demoId(piece.id)
    await expect(edition).toHaveAttribute('href', route)
    await expect(list.nth(index)).toContainText(piece.name)
    await expect(list.nth(index)).toContainText(piece.level)
    await expect(list.nth(index)).not.toContainText('Фрагмент')
    await section.getByRole('button', { name: 'Слушать — ' + piece.name }).click()
    await expect.poll(() => peak(page), { timeout: 12000 }).toBeGreaterThan(0.001)
    await expect(list.nth(index).getByRole('button', { name: /^Пауза/ })).toBeVisible()
    await edition.press('Enter')
    await expect(page).toHaveURL(route)
    const dialog = page.getByRole('dialog', { name: piece.name })
    await expect(dialog.getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible({ timeout: 15000 })
    await expect(dialog.getByRole('group', { name: 'Сложность аранжировки' })).toHaveCount(0)
    await expect(dialog.getByRole('link', { name: title })).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(story)
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => peak(page)).toBe(0)
  }
  expect(files).toEqual(pieces.map(({ id }) => '/api/media/' + demoId(id) + '/full.json'))
  expect(await article.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('Чайковский · из профиля в статью, затем к сборнику по порядку и обратно к маршу', async ({ page }) => {
  await page.goto('/?composer=tchaikovsky')
  const link = page.getByRole('link', { name: title })
  await expect(link).toHaveAttribute('href', story)
  await link.click()
  await expect(page).toHaveURL(story)
  const back = page.getByRole('button', { name: /Вернуться к нотам/ })
  await expect(back).toHaveCount(0)
  await page.getByRole('link', { name: /Открыть «Детский альбом»/ }).click()
  const catalog = '/?collection=childrens-album'
  await expect(page).toHaveURL(catalog)
  const cards = page.getByRole('article')
  await expect(cards.locator('h3')).toHaveText([pieces[1].name, pieces[2].name, pieces[0].name])
  await cards.getByRole('button', { name: pieces[2].name, exact: true }).click()
  const modal = page.getByRole('dialog', { name: pieces[2].name })
  await modal.getByRole('region', { name: 'В журнале' }).getByRole('link', { name: title }).click()
  await expect(page).toHaveURL(story)
  await expect(back).toHaveAccessibleName('Вернуться к нотам · Средний')
  await back.click()
  await expect(page).toHaveURL(catalog + '&score=' + demoId(38))
  await expect(modal.getByRole('region', { name: 'Просмотр нот' })).toBeFocused()
})

test('Детский альбом · пропавшую песенку не подменяют другой пьесой начального уровня', async ({ page }) => {
  await page.route(orderedEditions, async (route) => {
    const response = await route.fetch()
    const data: Schema['Catalog'] = await response.json()
    data.items = data.items.filter((item) => item.id !== demoId(14))
    await route.fulfill({ response, json: data })
  })
  await page.goto(story)
  const article = page.getByRole('article')
  await expect(article.getByRole('region', { name: 'Ноты к статье' }).getByRole('listitem')).toHaveCount(2)
  const passage = article.getByRole('region', { name: /Старинная французская песенка/ })
  await expect(passage.getByRole('heading')).toBeVisible()
  await expect(passage.getByRole('button')).toHaveCount(0)
  await expect(passage.getByRole('link')).toHaveCount(0)
  await expect(article.getByRole('region', { name: /Утренняя молитва/ }).getByRole('link')).toHaveAttribute(
    'href',
    story + '?score=' + demoId(26),
  )
})
