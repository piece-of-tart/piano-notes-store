import { randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { demoId } from '../src/collections'
import { instrument, peak } from './audio'

test('Бесплатные ноты · все страницы, масштаб и полный экран с одной загрузкой', async ({ page }) => {
  const id = demoId(13)
  let links = 0
  let downloads = 0
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path === '/api/media/' + id + '/pdf') links++
    if (path === '/api/download/' + id + '/pdf') downloads++
  })
  await page.goto('/?score=' + id)
  const reader = page.getByRole('region', { name: 'Просмотр нот' })
  const sheet = (n: number) => reader.getByRole('img', { name: 'Страница ' + n + ' из 3' })
  await expect(sheet(1)).toBeVisible({ timeout: 15_000 })
  const ink = await sheet(1).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    return data.some((value, i) => i % 4 === 0 && value < 100 && data[i + 3] === 255)
  })
  expect(ink).toBe(true)
  await expect(reader.getByRole('button', { name: 'Предыдущая страница' })).toBeDisabled()
  await reader.getByRole('button', { name: 'Следующая страница' }).click()
  await expect(sheet(2)).toBeVisible()
  const width = await sheet(2).evaluate((canvas) => canvas.clientWidth)
  await reader.getByRole('button', { name: 'Увеличить масштаб' }).click()
  await expect.poll(() => sheet(2).evaluate((canvas) => canvas.clientWidth)).toBeGreaterThan(width)
  await reader.getByRole('button', { name: 'Ноты на весь экран' }).click()
  await expect(reader.getByRole('button', { name: 'Выйти из полноэкранного режима' })).toBeVisible()
  await reader.getByLabel('Перейти на страницу').selectOption('3')
  await expect(sheet(3)).toBeVisible()
  await expect(reader.getByRole('button', { name: 'Следующая страница' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(reader.getByRole('button', { name: 'Ноты на весь экран' })).toBeVisible()
  await expect(sheet(3)).toBeVisible()
  await reader.getByRole('button', { name: 'Показать страницу целиком' }).click()
  await reader.getByRole('group', { name: 'Страница нот' }).press('ArrowLeft')
  await expect(sheet(2)).toBeVisible()
  expect([links, downloads]).toEqual([1, 1])
})

test('Полный экран · тот же плеер, пауза с клавиатуры и переход к началу', async ({ page, isMobile }) => {
  await instrument(page)
  const id = demoId(103)
  let tracks = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/media/' + id + '/full.json') tracks++
  })
  await page.goto('/?score=' + id)
  const reader = page.getByRole('region', { name: 'Просмотр нот' })
  const inline = page.getByRole('region', { name: 'MIDI-плеер' })
  const position = inline.getByLabel('Позиция', { exact: true })
  const music = reader.getByRole('group', { name: 'Управление музыкой' })
  const expand = reader.getByRole('button', { name: 'Ноты на весь экран' })
  await expect(music).toHaveCount(0)
  await inline.getByRole('button', { name: /Слушать —/ }).click()
  await expect.poll(() => peak(page), { timeout: 15_000 }).toBeGreaterThan(0.001)
  await inline.getByRole('button', { name: /Пауза —/ }).click()
  await position.press('End')
  await expect(reader.getByRole('img', { name: 'Страница 4 из 4' })).toBeVisible()
  await expand.click()
  await music.getByRole('button', { name: 'К началу пьесы' }).click()
  await expect(reader.getByRole('img', { name: 'Страница 1 из 4' })).toBeVisible()
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  await reader.getByRole('button', { name: 'Запомнить страницу' }).click()
  await reader.getByRole('button', { name: 'Следующая страница' }).click()
  await expect(reader.getByRole('img', { name: 'Страница 2 из 4' })).toBeVisible()
  expect(await reader.locator('.reader-tools').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await music.getByRole('button', { name: /Слушать —/ }).click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await music.getByRole('button', { name: /Пауза —/ }).press('Enter')
  await expect.poll(() => peak(page)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(expand).toBeFocused()
  await expect(reader.getByRole('img', { name: 'Страница 2 из 4' })).toBeVisible()
  await expect(inline.getByRole('button', { name: /Слушать —/ })).toBeVisible()
  expect(Number(await position.inputValue())).toBeGreaterThan(0)
  expect(tracks).toBe(1)
})

test('Закладка · возврат к странице, перенос и удаление', async ({ page }) => {
  const id = demoId(13)
  const reader = page.getByRole('region', { name: 'Просмотр нот' })
  const sheet = (n: number) => reader.getByRole('img', { name: 'Страница ' + n + ' из 3' })
  const jump = (n: number) => reader.getByRole('button', { name: 'К закладке на странице ' + n })
  await page.goto('/?score=' + id)
  await reader.getByRole('button', { name: 'Следующая страница' }).click()
  await expect(sheet(2)).toBeVisible()
  await reader.getByRole('button', { name: 'Запомнить страницу' }).click()
  await page.reload()
  await expect(sheet(1)).toBeVisible()
  await jump(2).click()
  await expect(sheet(2)).toBeVisible()
  await reader.getByRole('button', { name: 'Следующая страница' }).click()
  await reader.getByRole('button', { name: 'Перенести закладку сюда' }).click()
  await reader.getByRole('button', { name: 'Предыдущая страница' }).click()
  await jump(3).click()
  await expect(sheet(3)).toBeVisible()
  await reader.getByRole('button', { name: 'Убрать закладку' }).click()
  await page.reload()
  await expect(reader.getByRole('button', { name: 'Запомнить страницу' })).toBeEnabled()
  await expect(jump(3)).toHaveCount(0)
})

test('Закладка · неверный номер и запрет записи в браузере', async ({ page }) => {
  const id = demoId(13)
  await page.addInitScript((key) => {
    localStorage.setItem(key, '9999')
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (key === name) throw new DOMException('Storage full', 'QuotaExceededError')
      write.call(this, name, value)
    }
  }, 'pianoforma.bookmark.guest.' + id)
  await page.goto('/?score=' + id)
  const reader = page.getByRole('region', { name: 'Просмотр нот' })
  await reader.getByRole('button', { name: 'Запомнить страницу' }).click()
  await expect(reader.getByText('Закладка действует до закрытия нот.')).toBeVisible()
  await reader.getByRole('button', { name: 'Следующая страница' }).click()
  await expect(reader.getByRole('img', { name: 'Страница 2 из 3' })).toBeVisible()
  await reader.getByRole('button', { name: 'К закладке на странице 1' }).click()
  await expect(reader.getByRole('img', { name: 'Страница 1 из 3' })).toBeVisible()
})

test('Платные ноты · гостю только фрагмент, владельцу повторная загрузка после ошибки', async ({ page }) => {
  const id = demoId(1)
  let links = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/media/' + id + '/pdf') links++
  })
  await page.goto('/?score=' + id)
  const reader = page.getByRole('region', { name: 'Просмотр нот' })
  await expect(page.getByRole('img', { name: /Фрагмент нот/ })).toBeVisible()
  await expect(reader).toHaveCount(0)
  expect(links).toBe(0)
  const data = { name: 'Миша', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data })).ok()).toBe(true)
  const order = await (
    await page.request.post('/api/orders', { data: { scoreId: id, key: randomUUID() } })
  ).json()
  const payment = await page.request.post('/api/orders/' + order.id + '/simulate', {
    data: { status: 'paid' },
  })
  expect((await payment.json()).status).toBe('paid')
  await page.route('**/api/download/*/pdf?*', (route) => route.fulfill({ status: 403 }), { times: 1 })
  await page.reload()
  await expect(reader.getByRole('alert')).toContainText('Не удалось открыть ноты')
  await reader.getByRole('button', { name: 'Загрузить ещё раз' }).click()
  await expect(reader.getByRole('img', { name: 'Страница 1 из 2' })).toBeVisible({ timeout: 15_000 })
  expect(links).toBe(2)
})
