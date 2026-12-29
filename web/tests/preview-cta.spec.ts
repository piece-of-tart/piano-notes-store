import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { price, type Schema } from '../src/shared'

const player = (page: Page) => page.getByRole('region', { name: 'MIDI-плеер' })
const position = (page: Page) => player(page).getByLabel('Позиция', { exact: true })
const offer = (page: Page) => player(page).getByText('Открыть ноты', { exact: true })

async function finish(page: Page) {
  const slider = position(page)
  await expect(slider).toBeEnabled()
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0)
  await slider.press('End')
}

async function checkFit(page: Page) {
  await expect(offer(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 375, 700, 701, 1020, 1021, 1250, 1366]) {
    await page.setViewportSize({ width, height: 740 })
    const fits = await offer(page).evaluate((text) => {
      const box = text.closest('button')!.getBoundingClientRect()
      const info = text.parentElement!
      return [info, text, info.querySelector('strong')!].every((el) => {
        const rect = el.getBoundingClientRect()
        return (
          rect.left >= box.left - 1 &&
          rect.right <= box.right + 1 &&
          rect.bottom <= innerHeight &&
          el.scrollWidth <= el.clientWidth + 1
        )
      })
    })
    expect(fits, 'Ширина плеера ' + width).toBe(true)
  }
}

test('Превью · цена после окончания, выход к точным нотам без создания заказа', async ({ page }) => {
  const title = 'Лунная дорожка'
  const orders: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/api/orders')) orders.push(req.url())
  })
  await page.goto('/?q=' + encodeURIComponent(title))
  await page
    .getByRole('article')
    .getByRole('button', { name: 'Слушать — ' + title })
    .click()
  const p = player(page)
  const open = p.getByRole('button', { name: 'Открыть ноты — ' + title, exact: true })
  await expect(position(page)).toBeEnabled()
  await p.getByRole('button', { name: 'Пауза — ' + title }).click()
  await position(page).press('End')
  await expect(open).toContainText('Анна Ветрова')
  await expect(offer(page)).toHaveCount(0)
  await p.getByRole('button', { name: 'Слушать — ' + title }).click()
  await finish(page)
  await expect(open).toHaveAccessibleDescription(/Превью завершено.*290\s*₽/)
  await checkFit(page)
  await p.getByRole('button', { name: 'Слушать — ' + title }).click()
  await expect(open).toContainText('Анна Ветрова')
  await finish(page)
  await expect(offer(page)).toBeVisible()
  await open.press('Enter')
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(1))
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Купить ноты' })).toBeVisible()
  await expect(offer(page)).toHaveCount(0)
  expect(orders).toEqual([])
})

test('Очередь · переход без остановки и полная цена в конце последнего превью', async ({ page }) => {
  const amount = 99999999
  await page.route(
    (url) =>
      url.pathname === '/api/scores' && url.searchParams.get('ids') === [demoId(4), demoId(7)].join(','),
    async (route) => {
      const response = await route.fetch()
      const catalog: Schema['Catalog'] = await response.json()
      catalog.items[1].price = amount
      await route.fulfill({ response, json: catalog })
    },
  )
  await page.goto('/?collection=waltz')
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await expect(player(page)).toContainText('Осенний вальс')
  await finish(page)
  await expect(player(page)).toContainText('Вечерний Париж')
  await expect(offer(page)).toHaveCount(0)
  await finish(page)
  await expect(player(page)).toContainText(price(amount))
  await checkFit(page)
  await player(page).getByLabel('Предыдущая пьеса').click()
  await expect(player(page)).toContainText('Осенний вальс')
  await expect(offer(page)).toHaveCount(0)
})

test('Полная запись · у бесплатных и купленных нот в плеере остаётся автор', async ({ page }) => {
  const data = { name: 'Вера', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data })).ok()).toBe(true)
  const order = await page.request.post('/api/orders', { data: { scoreId: demoId(2), key: randomUUID() } })
  const payment = await page.request.post('/api/orders/' + (await order.json()).id + '/simulate', {
    data: { status: 'paid' },
  })
  expect((await payment.json()).status).toBe('paid')
  for (const [q, title, composer, status] of [
    ['BWV Anh. 114', 'Менуэт соль мажор, BWV Anh. 114', 'Кристиан Петцольд', 'Бесплатно'],
    ['Сады Киото', 'Сады Киото', 'Мария Ланская', 'Доступно'],
  ]) {
    await page.goto('/?q=' + encodeURIComponent(q))
    const article = page.getByRole('article').filter({ hasText: title })
    await expect(article).toContainText(status)
    await article.getByRole('button', { name: 'Слушать — ' + title }).click()
    await finish(page)
    await expect(player(page).getByRole('button', { name: 'Слушать — ' + title })).toBeVisible()
    await expect(player(page)).toContainText(composer)
    await expect(offer(page)).toHaveCount(0)
  }
})
