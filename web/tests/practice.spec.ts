import { randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { instrument, peak } from './audio'

test('Занятие · повтор A–B после покупки, сохранение темпа и удаление', async ({ page }) => {
  await instrument(page)
  const title = 'Лунная дорожка'
  const card = page.getByRole('article').filter({ hasText: title })
  const open = () => card.getByRole('button', { name: title, exact: true }).click()
  const modal = page.getByRole('dialog')
  const practice = modal.getByRole('button', { name: 'Разучить фрагмент' })
  const shortcut = page.getByRole('button', { name: 'Продолжить занятие — ' + title, exact: true })
  await page.goto('/')
  await open()
  await expect(modal.getByRole('button', { name: 'Купить ноты' })).toBeVisible()
  await expect(practice).toHaveCount(0)
  await page.keyboard.press('Escape')

  const credentials = { name: 'Мира', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data: credentials })).ok()).toBe(true)
  const {
    items: [score],
  } = await (await page.request.get('/api/scores', { params: { q: title } })).json()
  async function buyScore() {
    const order = await (
      await page.request.post('/api/orders', { data: { scoreId: score.id, key: randomUUID() } })
    ).json()
    const paid = await page.request.post('/api/orders/' + order.id + '/simulate', {
      data: { status: 'paid' },
    })
    expect((await paid.json()).status).toBe('paid')
  }
  await buyScore()
  await page.goto('/library')
  await open()
  await practice.click()
  const a = modal.getByLabel('Начало фрагмента')
  const b = modal.getByLabel('Конец фрагмента')
  await a.press('Shift+ArrowRight')
  await b.press('Home')
  // B cannot be moved below 1 second. Moving A to 1s pushes B to 2s.
  await a.press('Shift+ArrowRight')
  await expect(a).toHaveValue('1000')
  await expect(b).toHaveValue('2000')
  expect(await peak(page)).toBe(0)
  const position = modal.getByLabel('Позиция', { exact: true })
  const speed = modal.getByLabel('Скорость')
  await modal.getByRole('button', { name: 'Повторять фрагмент' }).click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.005)
  await expect(position).toHaveAttribute('min', '1000')
  await expect(position).toHaveAttribute('max', '2000')
  let previous = 1000
  await expect
    .poll(
      async () => {
        const now = Number(await position.inputValue())
        const wrapped = now < previous && now >= 1000
        previous = now
        return wrapped
      },
      { intervals: [80] },
    )
    .toBe(true)
  await speed.selectOption('0.75')
  await expect(modal.getByRole('button', { name: /Выйти из повтора/ })).toContainText('0,75×')
  await page.keyboard.press('Escape')
  await expect.poll(() => peak(page)).toBe(0)
  await expect(shortcut).toBeVisible()

  // Another owner of the same edition uses the same browser.
  expect((await page.request.post('/api/logout')).ok()).toBe(true)
  const other = { ...credentials, email: randomUUID() + '@piano.test' }
  expect((await page.request.post('/api/register', { data: other })).ok()).toBe(true)
  await buyScore()
  await page.goto('/library')
  await expect(card).toBeVisible()
  await expect(shortcut).toHaveCount(0)

  expect((await page.request.post('/api/logout')).ok()).toBe(true)
  expect((await page.request.post('/api/login', { data: credentials })).ok()).toBe(true)
  await page.goto('/library')
  await shortcut.click()
  await expect(modal.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.005)
  await expect(position).toHaveAttribute('min', '1000')
  await expect(position).toHaveAttribute('max', '2000')
  await expect(speed).toHaveValue('0.75')
  await page.keyboard.press('Escape')

  await page.goto('/library')
  await open()
  const resume = modal.getByRole('button', { name: /Продолжить занятие/ })
  await expect(resume).toContainText('0:01,0 – 0:02,0 · 0,75×')
  await expect(speed).toHaveValue('1')
  expect(await peak(page)).toBe(0)
  await resume.click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.005)
  await expect(speed).toHaveValue('0.75')
  await modal.getByRole('button', { name: /Выйти из повтора/ }).click()
  await expect.poll(() => peak(page)).toBe(0)
  await expect(position).toHaveAttribute('max', String(score.durationMs))
  await expect(speed).toHaveValue('1')
  await modal.getByRole('button', { name: 'Удалить занятие' }).click()
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await expect(shortcut).toHaveCount(0)
  await page.goto('/library')
  await open()
  await expect(practice).toBeVisible()
  await expect(resume).toHaveCount(0)
})
