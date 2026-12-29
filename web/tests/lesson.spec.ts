import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import lessonCues from '../src/lessonCues.json' with { type: 'json' }
import pageStarts from '../src/reader/pageStarts.json' with { type: 'json' }
import { practiceKey } from '../src/player/practice'
import { instrument, peak } from './audio'

test('Разбор пьесы · после покупки доступны оба повтора, своё занятие меняется только явно', async ({
  page,
}) => {
  const id = demoId(1)
  const media = '/api/media/' + id + '/'
  const privateFiles: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if ([media + 'pdf', media + 'full.json', media + 'midi'].includes(path)) privateFiles.push(path)
  })
  await instrument(page)
  const dialog = page.getByRole('dialog')
  const lesson = dialog.getByRole('group', { name: 'Разбор пьесы' })
  const first = lesson.getByRole('button', { name: /такты 1–4/ })
  const middle = lesson.getByRole('button', { name: /такты 17–20/ })
  const position = dialog.getByLabel('Позиция', { exact: true })
  const speed = dialog.getByLabel('Скорость')

  async function checkPreview() {
    await page.goto('/?score=' + id)
    await expect(lesson).toContainText('Такты 1–4')
    await expect(lesson).toContainText('Такты 17–20')
    await expect(lesson).toContainText('После покупки')
    // Wait for the free technique link before asserting that both paid loops are still locked.
    await expect(lesson.getByRole('button')).toHaveAccessibleName(/^Попробовать приём бесплатно/)
    await expect(first).toHaveCount(0)
    await expect(middle).toHaveCount(0)
    expect(privateFiles).toEqual([])
  }
  async function register() {
    const data = { name: 'Мира', email: randomUUID() + '@piano.test', password: 'piano-demo' }
    const registration = await page.request.post('/api/register', { data })
    expect(registration.ok()).toBe(true)
    return (await registration.json()).id as string
  }

  await checkPreview()
  const preview = page.waitForResponse('**' + media + 'preview.json')
  await dialog.getByRole('button', { name: /Слушать —/ }).click()
  expect((await preview).ok()).toBe(true)
  const key = practiceKey(await register(), id)
  await checkPreview()
  await dialog.getByRole('button', { name: 'Купить ноты' }).click()
  await page.getByRole('button', { name: 'Подтвердить оплату' }).click()
  const open = page.getByRole('button', { name: 'Открыть ноты' })
  await expect(open).toBeVisible()
  expect(privateFiles).toEqual([])
  const original = JSON.stringify({ start: 2000, end: 5000, speed: 1, updatedAt: 12345 })
  const saved = () => page.evaluate((k) => localStorage.getItem(k), key)
  await page.evaluate(([k, value]) => localStorage.setItem(k, value), [key, original])
  await open.click()
  await expect(middle).toBeVisible()
  expect((await middle.boundingBox())!.y).toBeGreaterThan((await first.boundingBox())!.y)
  expect(privateFiles).not.toContain(media + 'full.json')
  const full = page.waitForResponse('**' + media + 'full.json')
  await middle.press('Enter')
  expect((await full).ok()).toBe(true)
  await expect(position).toHaveAttribute('min', '50537')
  await expect(position).toHaveAttribute('max', '63169')
  await expect(speed).toHaveValue('0.75')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await middle.click()
  await expect(middle).toHaveAccessibleName(/Продолжить повтор/)
  await expect.poll(() => peak(page)).toBe(0)
  await speed.selectOption('0.5')
  await middle.click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await first.click()
  await expect(position).toHaveAttribute('min', '0')
  await expect(position).toHaveAttribute('max', '12643')
  await expect(speed).toHaveValue('0.5')
  await expect(first).toHaveAccessibleName(/Приостановить повтор/)
  await dialog.getByRole('button', { name: 'Выйти из примера' }).click()
  await expect(dialog.getByRole('button', { name: /Продолжить занятие/ })).toBeVisible()
  expect(await saved()).toBe(original)

  // At the first played attack on the second sheet the reader advances.
  // Starting another lesson should also take it back to the first sheet.
  const follow = dialog.getByRole('button', { name: 'Листать за музыкой' })
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  await position.fill('78946')
  await expect(dialog.getByRole('img', { name: 'Страница 1 из 2' })).toBeVisible()
  await position.fill('78947')
  await expect(dialog.getByRole('img', { name: 'Страница 2 из 2' })).toBeVisible()
  await middle.click()
  await expect(dialog.getByRole('img', { name: 'Страница 1 из 2' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Заменить моё занятие' }).click()
  await expect
    .poll(async () => JSON.parse((await saved()) ?? 'null'))
    .toMatchObject({
      start: 50537,
      end: 63169,
      speed: 0.75,
    })
  expect(privateFiles.filter((file) => file.endsWith('/full.json'))).toHaveLength(1)

  // Another tab signs in with an account that has no rights to the score.
  await first.click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  expect((await page.request.post('/api/logout')).ok()).toBe(true)
  const other = await register()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => peak(page)).toBe(0)
  privateFiles.length = 0
  await checkPreview()
  expect(await page.evaluate((k) => localStorage.getItem(k), practiceKey(other, id))).toBeNull()
})

test('Разбор пьесы · на невысоком экране видны фрагмент, прослушивание и цена', async ({ page }) => {
  const id = demoId(1)
  await page.goto('/?score=' + id)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Купить ноты' })).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  await expect(dialog.getByRole('img', { name: /Фрагмент нот/ })).toHaveJSProperty('complete', true)
  for (const [width, height] of [
    [320, 640],
    [568, 320],
    [640, 360],
    [844, 390],
    [390, 844],
    [1366, 800],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(dialog.getByRole('button', { name: /Слушать —/ })).toBeInViewport({ ratio: 0.99 })
    await expect(dialog.getByRole('button', { name: 'Купить ноты' })).toBeInViewport({ ratio: 0.99 })
    await expect(dialog.getByRole('button', { name: 'Увеличить ноты' })).toBeInViewport()
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  }
})

test('Разбор пьесы · оба упражнения и возврат к началу у всех двенадцати записей', async ({ page }) => {
  const data = { name: 'Борис', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const user = await page.request.post('/api/register', { data })
  expect(user.ok()).toBe(true)
  const account = (await user.json()).id
  await instrument(page)
  const dialog = page.getByRole('dialog')
  const steps = dialog.getByRole('group', { name: 'Разбор пьесы' }).getByRole('button')
  const position = dialog.getByLabel('Позиция', { exact: true })
  expect(lessonCues).toHaveLength(12)
  for (const entry of lessonCues) {
    const id = demoId(entry.number)
    await test.step('Издание №' + entry.number, async () => {
      const order = await page.request.post('/api/orders', { data: { scoreId: id, key: randomUUID() } })
      expect(order.ok()).toBe(true)
      const payment = await page.request.post('/api/orders/' + (await order.json()).id + '/simulate', {
        data: { status: 'paid' },
      })
      expect((await payment.json()).status).toBe('paid')
      await page.goto('/?score=' + id)
      await expect(steps).toHaveCount(2)
      const pageTwo = pageStarts.find((c) => c.number === entry.number)
      await expect(
        dialog.getByRole('img', { name: pageTwo ? 'Страница 1 из 2' : 'Страница 1 из 1' }),
      ).toBeVisible()
      for (const [index, start, end] of [
        [0, 0, entry.firstEnd],
        [1, entry.middleStart, entry.middleEnd],
      ]) {
        await steps.nth(index).click()
        await expect(position).toHaveAttribute('min', String(start))
        await expect(position).toHaveAttribute('max', String(end))
        await expect.poll(async () => Number(await position.inputValue())).toBeGreaterThan(start)
        await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
      }
      await dialog.getByRole('button', { name: 'Выйти из примера' }).click()
      if (pageTwo) {
        await position.fill(String(pageTwo.startMs))
        await expect(dialog.getByRole('img', { name: 'Страница 2 из 2' })).toBeVisible()
        await position.fill('0')
        await expect(dialog.getByRole('img', { name: 'Страница 1 из 2' })).toBeVisible()
      } else {
        await expect(dialog.getByRole('button', { name: 'Листать за музыкой' })).toHaveCount(0)
      }
      expect(await page.evaluate((k) => localStorage.getItem(k), practiceKey(account, id))).toBeNull()
    })
  }
})
