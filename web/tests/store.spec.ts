import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { instrument, peak } from './audio'
import { classics as classicalCatalog } from '../test-support/seed'
import { allowLateScoreResponse } from './score-requests'

async function downloadScores(page: Page) {
  for (const [label, suffix] of [
    ['Скачать PDF', '.pdf'],
    ['MIDI', '.mid'],
  ]) {
    const pending = page.waitForEvent('download')
    await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click()
    const file = await pending
    expect(file.suggestedFilename().endsWith(suffix)).toBe(true)
    expect(await file.failure()).toBeNull()
  }
}

test('Q8 · фильтры, переключение вида, избранное и пустой результат', async ({ page }) => {
  await page.goto('/')
  const scores = page.getByRole('article')
  await expect(scores).toHaveCount(12)
  await page.getByRole('searchbox').fill('Ветрова')
  await page.getByRole('searchbox').press('Enter')
  await page.getByLabel('Сложность', { exact: true }).selectOption('1')
  await page.getByLabel('Цена', { exact: true }).selectOption('20000')
  await page.getByLabel('Сортировка').selectOption('asc')
  await expect(scores.first()).toContainText('Снег за окном')
  await expect(scores).toHaveCount(2)
  await page.getByLabel('Список', { exact: true }).click()
  await scores
    .first()
    .getByLabel(/В избранное/)
    .click()
  await page.getByRole('navigation').getByText('Избранное').click()
  await page.reload()
  await expect(scores).toHaveCount(1)
  await scores
    .first()
    .getByLabel(/Убрать из избранного/)
    .click()
  await expect(page.getByText('Сохраните любимые ноты')).toBeVisible()
  await page.getByText('Перейти в каталог').click()
  await page.getByRole('searchbox').fill('другая пьеса')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await page.getByLabel('Очистить поиск').click()
  await expect(scores).toHaveCount(12)
})

test('Бесплатная классика · страницы каталога, уровни и доступ без аккаунта', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Бесплатная классика' }).click()
  const cost = page.getByLabel('Цена', { exact: true })
  const level = page.getByLabel('Сложность', { exact: true })
  const scores = page.getByRole('article')
  await expect(cost).toHaveValue('0')
  await expect(
    page.getByRole('heading', { name: 'Каталог нот ' + classicalCatalog.length, exact: true }),
  ).toBeVisible()
  await expect(scores.filter({ hasText: 'Бесплатно' })).toHaveCount(12)
  const next = page.getByRole('button', { name: 'Далее' })
  await next.click()
  await expect(page).toHaveURL(/page=2/)
  await page.reload()
  await expect(cost).toHaveValue('0')
  await expect(page.getByText('2 / ' + Math.ceil(classicalCatalog.length / 12))).toBeVisible()
  for (const label of ['Начальный', 'Средний', 'Сложный']) {
    await level.selectOption({ label })
    await expect(scores.first()).toContainText(label)
    await expect(scores.first()).toContainText('Бесплатно')
    await expect(page).not.toHaveURL(/page=/)
  }
  await level.selectOption('')
  await cost.selectOption('')
  await expect(page).not.toHaveURL(/maxPrice=/)
  await expect(scores.filter({ hasText: 'Бесплатно' })).toHaveCount(0)
  await cost.selectOption({ label: 'Бесплатно' })
  await expect(scores.filter({ hasText: 'Бесплатно' })).toHaveCount(12)
  await scores
    .first()
    .getByRole('button', { name: /В избранное/ })
    .click()
  await page.getByRole('navigation').getByText('Избранное').click()
  await expect(scores).toHaveCount(1)
  await expect(scores).toContainText('Бесплатно')
  await scores.getByRole('heading').getByRole('button').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Бесплатно')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Купить ноты' })).toHaveCount(0)
  const full = page.waitForResponse('**/api/media/*/full.json')
  await dialog.getByRole('button', { name: /Слушать/ }).click()
  expect((await full).ok()).toBe(true)
  await expect(dialog.getByLabel('Позиция')).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'Разучить фрагмент' })).toBeVisible()
  await downloadScores(page)
})

test('Q3, Q8 · звук, пауза, громкость, перемотка, скорость и повтор после ошибки', async ({ page }) => {
  await instrument(page)
  await page.goto('/')
  const item = page.getByRole('article').filter({ hasText: 'Лунная дорожка' })
  const play = item.getByRole('button', { name: /Слушать/ })
  await expect(play).toBeVisible()
  expect(await peak(page)).toBe(0)
  await page.route('**/preview.json', (route) => route.abort(), { times: 1 })
  await play.click()
  await expect(page.getByRole('alert')).toContainText('Не удалось воспроизвести')
  await item.getByRole('button', { name: /Повторить/ }).click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.005)
  const player = page.getByRole('region', { name: 'MIDI-плеер' })
  await player.getByLabel('Пауза', { exact: false }).click()
  await expect.poll(() => peak(page)).toBe(0)
  const seek = player.getByLabel('Позиция')
  await seek.press('ArrowRight')
  expect(Number(await seek.inputValue())).toBeGreaterThanOrEqual(1000)
  await player.getByLabel('Скорость').selectOption('1.5')
  await player.getByRole('button', { name: /Слушать/ }).press('Enter')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.005)
  await player.getByLabel('Выключить звук').click()
  await expect.poll(() => peak(page)).toBe(0)
  await player.getByLabel('Включить звук').click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.005)
  await page.getByRole('navigation').getByText('Избранное').click()
  await expect.poll(() => peak(page)).toBe(0)
  await expect(player).toHaveCount(0)
})

test('Q4, Q6, Q8 · поиск, регистрация, покупка и загрузка в новой сессии', async ({
  page,
  browser,
  baseURL,
}) => {
  const email = randomUUID() + '@piano.test'
  await page.goto('/')
  const search = page.getByRole('searchbox')
  await search.fill('Лунная дорожка')
  await search.press('Enter')
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Лунная дорожка', exact: true }).press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('img')).toBeVisible()
  const buy = dialog.getByRole('button', { name: 'Купить ноты' })
  await expect(buy).toBeEnabled()
  await buy.press('Enter')
  await dialog.getByText('Создать аккаунт').press('Enter')
  await dialog.getByLabel('Имя').fill('Лена')
  await dialog.getByLabel('Электронная почта').fill(email)
  await dialog.getByLabel('Пароль').fill('piano-demo')
  await dialog.getByText('Зарегистрироваться').press('Enter')
  // The card is inert while the just-created account's access is refreshed.
  await expect(buy).toBeEnabled()
  await buy.press('Enter')
  await expect(page.getByText('Тестовая оплата', { exact: true })).toBeVisible()
  await page.getByText('Подтвердить оплату').press('Enter')
  await page.getByText('Открыть библиотеку').press('Enter')
  await expect(page.getByRole('article')).toHaveCount(1)
  const other = await browser.newPage({ baseURL })
  try {
    await other.goto('/library')
    const modal = other.getByRole('dialog')
    await modal.getByLabel('Электронная почта').fill(email)
    await modal.getByLabel('Пароль').fill('piano-demo')
    await modal.getByText('Войти', { exact: true }).click()
    await other.getByRole('button', { name: 'Лунная дорожка', exact: true }).click()
    await downloadScores(other)
  } finally {
    await other.close()
  }
})

test('Закрытая карточка не открывается снова при задержке ответа после входа', async ({ page }) => {
  await allowLateScoreResponse(page, demoId(2))
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: 'Сады Киото', exact: true }).click()
  await dialog.getByText('Купить ноты').click()
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/scores/*', async (route) => {
    await wait
    await route.continue()
  })
  await dialog.getByLabel('Электронная почта').fill('buyer@piano.test')
  await dialog.getByLabel('Пароль').fill('piano-demo')
  // The dialog can render before React starts the post-login lookup.
  // Close it with that exact request in flight, then check its late response.
  const lookup = page.waitForRequest('**/api/scores/*')
  await dialog.getByText('Войти', { exact: true }).click()
  const request = await lookup
  await expect(dialog.getByText('Купить ноты')).toBeVisible()
  await expect(dialog.getByText('Купить ноты')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  release()
  const response = await request.response()
  expect(response?.ok()).toBe(true)
  expect(await response?.json()).toMatchObject({ title: 'Сады Киото' })
  await expect(page.getByRole('button', { name: 'Слушатель' })).toBeVisible()
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
  await expect(dialog).toHaveCount(0)
})

test('Q3 · вход через шапку во время превью сбрасывает фрагмент до запуска полной записи', async ({
  page,
}) => {
  const credentials = { name: 'Ася', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data: credentials })).ok()).toBe(true)
  const {
    items: [score],
  } = await (await page.request.get('/api/scores', { params: { q: 'Лунная дорожка' } })).json()
  const order = await (
    await page.request.post('/api/orders', { data: { scoreId: score.id, key: randomUUID() } })
  ).json()
  const result = await page.request.post('/api/orders/' + order.id + '/simulate', {
    data: { status: 'paid' },
  })
  expect((await result.json()).status).toBe('paid')
  expect((await page.request.post('/api/logout')).ok()).toBe(true)
  await page.goto('/')
  const item = page.getByRole('article').filter({ hasText: score.title })
  const seek = page.getByLabel('Позиция')
  await item.getByRole('button', { name: /Слушать/ }).click()
  await expect(seek).toBeEnabled()
  await expect(seek).toHaveAttribute('max', String(score.previewMs))
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Электронная почта').fill(credentials.email)
  await dialog.getByLabel('Пароль').fill(credentials.password)
  await dialog.getByText('Войти', { exact: true }).click()
  await expect(item).toContainText('Доступно')
  await expect(seek).toHaveCount(0)
  await item.getByRole('button', { name: score.title, exact: true }).click()
  await expect(seek).toHaveAttribute('max', String(score.durationMs))
  const full = page.waitForResponse('**/api/media/' + score.id + '/full.json')
  await dialog.getByRole('button', { name: /Слушать/ }).click()
  expect((await full).ok()).toBe(true)
  await expect(seek).toBeEnabled()
  await expect(seek).toHaveAttribute('max', String(score.durationMs))
})

test('Заказ · купленное издание доступно сразу и из истории', async ({ page }) => {
  const data = { name: 'Мира', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/register', { data })).ok()).toBe(true)
  const id = '10000000-0000-4000-8000-000000000001'
  await page.goto('/?score=' + id)
  const dialog = page.getByRole('dialog', { name: 'Лунная дорожка' })
  await dialog.getByRole('button', { name: 'Купить ноты' }).click()
  const version = page.getByText(/Средний уровень · PDF, 2 стр. · MIDI/)
  await expect(version).toContainText('Анна Ветрова')
  await page.getByRole('button', { name: 'Подтвердить оплату' }).click()
  const open = page.getByRole('button', { name: 'Открыть ноты', exact: true })
  await open.click()
  await expect(page).toHaveURL(new RegExp('/library[?]score=' + id))
  await expect(dialog.getByRole('button', { name: 'Скачать PDF' })).toBeVisible()
  await page.goto('/orders')
  await expect(version).toContainText('Анна Ветрова')
  await open.click()
  await expect(dialog.getByRole('img', { name: 'Страница 1 из 2' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/library$/)
})
