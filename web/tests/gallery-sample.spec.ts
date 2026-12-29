import { randomUUID } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { demoId } from '../src/collections'

const title = 'Лунная дорожка'
const search = (q: string) => '/?q=' + encodeURIComponent(q)
const media = (n: number, file: string) => '/api/media/' + demoId(n) + '/' + file
const card = (page: Page, name = title) => page.getByRole('article').filter({ hasText: name })
const sample = (article: Locator) => article.locator('.gallery-sample img')
const play = (article: Locator) => article.getByRole('button', { name: /^Слушать —/ }).click()

function watchMedia(page: Page) {
  const paths: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/media/') || path.startsWith('/api/download/')) paths.push(path)
  })
  return paths
}

async function hear(page: Page) {
  const position = page.getByRole('region', { name: 'MIDI-плеер' }).getByLabel('Позиция', { exact: true })
  await expect.poll(async () => Number(await position.inputValue())).toBeGreaterThan(0)
}

test('Образец · играет только выбранное превью, пауза, избранное и увеличение тех же нот', async ({
  page,
}) => {
  const paths = watchMedia(page)
  await page.goto(search(title))
  const article = card(page)
  await expect(article).toBeVisible()
  expect(paths).toEqual([])
  await play(article)
  const sheet = sample(article)
  await expect(sheet).toBeVisible()
  await expect(sheet).toHaveAttribute('src', media(1, 'preview.png'))
  await article.getByRole('button', { name: /^Пауза/ }).click()
  await expect(sheet).toBeHidden()
  await play(article)
  await expect(sheet).toBeVisible()
  await article.getByRole('button', { name: /^В избранное/ }).click()
  await expect(article.getByRole('button', { name: /^Убрать из избранного/ })).toBeVisible()
  expect(paths).toEqual([media(1, 'preview.json'), media(1, 'preview.png')])

  // The enlarged hit area belongs to the title. Click through the paper exactly like a reader.
  await article.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const rect = (await sheet.boundingBox())!
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(1))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: /^Пауза/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Увеличить ноты' }).click()
  await expect(dialog.getByRole('button', { name: 'Свернуть ноты' })).toBeVisible()
  await expect(dialog.getByRole('img')).toHaveAttribute('src', media(1, 'preview.png'))
})

test('Образец · скрытая вкладка, движение отключено, сетка и список при повороте экрана', async ({
  page,
}) => {
  const paths = watchMedia(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(search(title))
  const article = card(page)
  const sheet = sample(article)
  const hide = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  await hide(true)
  await play(article)
  await hear(page)
  expect(paths).toEqual([media(1, 'preview.json')])
  await hide(false)
  await expect(sheet).toBeVisible()
  await expect(article.locator('.gallery-leaf')).toHaveCSS('animation-name', 'none')
  await hide(true)
  await expect(sheet).toBeHidden()
  await hide(false)
  await expect(sheet).toBeVisible()
  await page.setViewportSize({ width: 740, height: 375 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(article).not.toBeInViewport()
  await expect(sheet).toBeHidden()
  for (const name of ['Сетка', 'Список']) {
    await page.getByRole('button', { name, exact: true }).click()
    for (const [width, height] of [
      [320, 740],
      [740, 375],
      [1366, 850],
    ]) {
      await page.setViewportSize({ width, height })
      await article.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await expect(sheet).toBeVisible()
      const clear = await sheet.evaluate((image) => {
        const paper = image.parentElement!.getBoundingClientRect()
        const frame = image.closest('.cover')!
        const box = frame.getBoundingClientRect()
        return (
          getComputedStyle(image).objectFit === 'contain' &&
          paper.width > 40 &&
          paper.height > 15 &&
          paper.left >= box.left &&
          paper.right <= box.right &&
          paper.top >= box.top &&
          paper.bottom <= box.bottom &&
          [...frame.querySelectorAll('button, .duration')].every((control) => {
            const rect = control.getBoundingClientRect()
            return (
              rect.right <= paper.left ||
              rect.left >= paper.right ||
              rect.top >= paper.bottom ||
              rect.bottom <= paper.top
            )
          })
        )
      })
      expect(clear, name + ' ' + width).toBe(true)
    }
  }
  expect(paths).toEqual([media(1, 'preview.json'), media(1, 'preview.png')])
  await page.getByLabel('Позиция', { exact: true }).press('End')
  await expect(article.getByRole('button', { name: /^Слушать/ })).toBeVisible()
  await expect(sheet).toBeHidden()
})

test('Образец · смена записи до ответа, ошибка картинки не прерывает звук', async ({ page }) => {
  const paths = watchMedia(page)
  let release!: () => void
  const delayed = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**' + media(4, 'preview.png'), async (route) => {
    const response = await route.fetch()
    await delayed
    await route.fulfill({ response })
  })
  await page.route('**' + media(7, 'preview.png'), (route) => route.abort())
  await page.goto('/?collection=waltz')
  const first = card(page, 'Осенний вальс')
  const second = card(page, 'Вечерний Париж')
  await play(first)
  await expect.poll(() => paths).toContain(media(4, 'preview.png'))
  await play(second)
  await expect.poll(() => paths).toContain(media(7, 'preview.png'))
  release()
  await expect(sample(first)).toHaveCount(0)
  await expect(sample(second)).toHaveCount(0)
  await expect(second.locator('.art')).toBeVisible()
  await hear(page)
  await second.getByRole('button', { name: /^Пауза/ }).click()
  expect(paths.filter((path) => path.endsWith('.png'))).toEqual([
    media(4, 'preview.png'),
    media(7, 'preview.png'),
  ])
})

test('Образец · бесплатные и купленные издания сохраняют обычную обложку', async ({ page }) => {
  const paths = watchMedia(page)
  const data = { name: 'Вера', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data })).ok()).toBe(true)
  const order = await page.request.post('/api/orders', { data: { scoreId: demoId(2), key: randomUUID() } })
  const payment = await page.request.post('/api/orders/' + (await order.json()).id + '/simulate', {
    data: { status: 'paid' },
  })
  expect((await payment.json()).status).toBe('paid')
  for (const q of ['BWV Anh. 114', 'Сады Киото']) {
    await page.goto(search(q))
    const article = card(page, q)
    await play(article)
    await hear(page)
    await expect(article.locator('.gallery-sample')).toHaveCount(0)
  }
  expect(paths).toEqual([media(106, 'full.json'), media(2, 'full.json')])
})
