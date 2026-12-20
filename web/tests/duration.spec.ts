import { randomUUID } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { clock, type Schema } from '../src/shared'

async function checkLayout(card: Locator) {
  const fits = await card.evaluate((article) => {
    const box = article.getBoundingClientRect()
    const play = article.querySelector('.play')!.getBoundingClientRect()
    return [...article.querySelectorAll('time')].every((time) => {
      const rect = (time.closest('.duration') ?? time).getBoundingClientRect()
      return (
        rect.width > 0 &&
        rect.left >= box.left &&
        rect.right <= box.right &&
        rect.top >= box.top &&
        rect.bottom <= box.bottom &&
        (rect.left >= play.right || rect.top >= play.bottom || rect.bottom <= play.top)
      )
    })
  })
  expect(fits).toBe(true)
}

async function checkViews(page: Page, card: Locator, times: string[]) {
  for (const name of ['Сетка', 'Список']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(card.getByRole('time')).toHaveCount(times.length)
    for (const value of times) await expect(card.getByText(value, { exact: true })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await checkLayout(card)
  }
}

test('Длительность · до покупки видны оба времени, владельцу доступна вся запись', async ({ page }) => {
  const title = 'Лунная дорожка'
  const catalog: Schema['Catalog'] = await (
    await page.request.get('/api/scores', { params: { q: title } })
  ).json()
  const score = catalog.items.find((s) => s.id === demoId(1))!
  expect(score.previewMs).toBeLessThan(score.durationMs)
  const media: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/media/')) media.push(request.url())
  })
  await page.goto('/?q=' + encodeURIComponent(title))
  const card = page.getByRole('article').filter({ hasText: title })
  await checkViews(page, card, ['Превью ' + clock(score.previewMs), 'Целиком ' + clock(score.durationMs)])
  expect(await card.ariaSnapshot()).toContain('Превью —')
  expect(await card.ariaSnapshot()).toContain('Целиком —')

  const data = { name: 'Дарья', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data })).ok()).toBe(true)
  const order = await page.request.post('/api/orders', { data: { scoreId: score.id, key: randomUUID() } })
  expect(order.ok()).toBe(true)
  const payment = await page.request.post('/api/orders/' + (await order.json()).id + '/simulate', {
    data: { status: 'paid' },
  })
  expect((await payment.json()).status).toBe('paid')
  await page.reload()
  await expect(card).toContainText('Доступно')
  await checkViews(page, card, [clock(score.durationMs)])
  expect(await card.ariaSnapshot()).toContain('Запись —')
  expect(media).toEqual([])

  // Logout on the default route keeps the catalog mounted.
  await page.goto('/')
  await expect(card).toContainText('Доступно')
  await page.locator('.account').click()
  await page.getByRole('button', { name: 'Выйти', exact: true }).click()
  await expect(card).toContainText('Превью ' + clock(score.previewMs))
  await expect(card).not.toContainText('Доступно')
  const preview = page.waitForResponse('**/api/media/' + score.id + '/preview.json')
  await card.getByRole('button', { name: /Слушать/ }).click()
  expect((await preview).ok()).toBe(true)
  expect(media.map((url) => new URL(url).pathname)).toEqual(['/api/media/' + score.id + '/preview.json'])
})

test('Длительность · на 320 пикселях учебный фрагмент не закрывает кнопку прослушивания', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 })
  // Keep the first teaching excerpt unchanged and simulate a longer label on the second.
  await page.route(
    (url) => url.pathname === '/api/scores' && url.searchParams.get('level') === '1',
    async (route) => {
      const response = await route.fetch()
      const catalog: Schema['Catalog'] = await response.json()
      for (const score of catalog.items) {
        if (score.id === demoId(102)) score.durationMs = 641000
      }
      await route.fulfill({ response, json: catalog })
    },
  )
  await page.goto('/?arranged=true&level=1')
  const cards = page.getByRole('article')
  await checkViews(page, cards.filter({ hasText: 'К Элизе' }), ['Фрагмент 0:41'])
  await checkViews(page, cards.filter({ hasText: 'В пещере горного короля' }), ['Фрагмент 10:41'])
  await expect(page.getByText(/^Превью/)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
