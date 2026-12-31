import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import type { Score } from '../src/shared'
import { cleanupOptions, moderator, test } from './cleanup'

const file = (name: string) => fileURLToPath(new URL(name, import.meta.url))

async function signIn(page: Page, role: 'seller' | 'moderator') {
  await page.goto(role === 'seller' ? '/studio' : '/moderation')
  const dialog = page.getByRole('dialog', { name: 'Аккаунт' })
  await dialog.getByLabel('Электронная почта').fill(role + '@piano.test')
  await dialog.getByLabel('Пароль').fill('piano-demo')
  await dialog.getByRole('button', { name: 'Войти' }).click()
  await expect(
    page.getByRole('heading', { name: role === 'seller' ? 'Кабинет продавца' : 'Модерация' }),
  ).toBeVisible()
}

async function checkWidth(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true)
}

test('Q1 · черновик, проверка, исправление, выпуск и снятие издания', async ({ page, onFailure }) => {
  const title = 'Пробный этюд ' + randomUUID().slice(0, 12)
  const entry = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
  const save = page.getByRole('button', { name: 'Сохранить издание' })
  const unlink = async () => {
    const response = await page.request.post('/api/logout')
    expect(response.ok()).toBe(true)
  }
  async function upload() {
    await entry.getByRole('button', { name: 'Редактировать' }).click()
    await expect(page.getByLabel('Название')).toHaveValue(title)
    await page.getByLabel('Ноты в PDF').setInputFiles(file('../../seed/editions/scores/01.pdf'))
    await page.getByLabel('Запись MIDI').setInputFiles(file('../../seed/editions/scores/01.mid'))
    await page.getByRole('checkbox', { name: /есть права/ }).check()
    await save.click()
    await expect(entry.getByText('Файлы готовы', { exact: true })).toBeVisible({ timeout: 20000 })
    await checkWidth(page)
  }
  async function submit() {
    await entry.getByRole('button', { name: 'Отправить на проверку' }).click()
    await expect(entry.getByText('На проверке', { exact: true })).toBeVisible()
    await expect(entry.getByRole('button', { name: 'Редактировать' })).toHaveCount(0)
    await checkWidth(page)
  }

  await signIn(page, 'seller')
  await page.getByRole('button', { name: 'Добавить ноты' }).click()
  await page.getByLabel('Название').fill(title)
  await page.getByLabel('Композитор').fill('Демо')
  await page.getByLabel('Аранжировщик').fill('А. Пример')
  await page.getByLabel('Сложность').selectOption('2')
  const key = page.getByRole('combobox', { name: 'Тональность', exact: true })
  await expect(key).toHaveValue('')
  await key.selectOption('Am')
  await page.getByRole('checkbox', { name: 'Этюды' }).check()
  await page.getByRole('checkbox', { name: 'Драма' }).check()
  await page.getByLabel('Цена, ₽').fill('200')
  await expect(page.getByRole('radio', { name: 'Обложка 1', exact: true })).toBeVisible()
  await page.getByRole('radio', { name: 'Обложка 24', exact: true }).check()
  await page.getByRole('radio', { name: 'Обложка 25', exact: true }).check()
  const previewArt = page.locator('.studio-cover-preview .art')
  await expect(previewArt).toHaveAttribute('src', '/media/images/25/small')
  const lastCover = page.getByRole('radio', { name: 'Обложка 36', exact: true })
  await lastCover.check()
  await expect(previewArt).toHaveAttribute('src', '/media/images/36/small')
  await page.getByRole('checkbox', { name: /есть права/ }).check()
  await checkWidth(page)
  const [created] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/scores')),
    save.click(),
  ])
  expect(created.ok()).toBe(true)
  const draft: Score = await created.json()
  expect(draft).toMatchObject({ title, state: 'draft' })
  onFailure(moderator, async (request) => {
    const path = '/api/scores/' + draft.id
    const score: Score = await (await request.get(path, cleanupOptions)).json()
    if (score.id !== draft.id || score.title !== title) throw new Error('Издание не принадлежит сценарию')
    if (score.state === 'published' || score.state === 'in_review') {
      const action = score.state === 'published' ? 'unlist' : 'reject'
      await request.post(path + '/' + action, {
        ...cleanupOptions,
        data: { reason: 'Завершение тестового сценария' },
      })
    }
  })
  await expect(entry.getByText('Черновик', { exact: true })).toBeVisible()
  await upload()
  await entry.getByRole('button', { name: 'Редактировать' }).click()
  await expect(page.getByText(/Предыдущие файлы сохранятся/)).toBeVisible()
  await expect(lastCover).toBeChecked()
  await expect(key).toHaveValue('Am')
  await page.getByLabel('Цена, ₽').fill('245,75')
  await page.getByRole('checkbox', { name: /есть права/ }).check()
  await save.click()
  await expect(entry).toHaveCount(1)
  await expect(entry).toContainText('245,75')
  await expect(entry.getByText('Файлы готовы', { exact: true })).toBeVisible()
  await submit()
  await unlink()

  await signIn(page, 'moderator')
  await entry.getByRole('button', { name: 'Просмотр' }).click()
  const details = page.getByRole('dialog', { name: title })
  await expect(details.getByRole('button', { name: 'Скачать PDF' })).toBeVisible()
  await expect(details.locator('.edition-key')).toHaveText('Ля минор')
  await expect(details.getByRole('button', { name: /Слушать/ })).toBeVisible()
  await details.getByRole('button', { name: 'Глазами покупателя' }).click()
  await expect(details.getByRole('img', { name: /Фрагмент нот/ })).toBeVisible()
  await expect(details.getByRole('button', { name: 'Купить ноты' })).toBeDisabled()
  await expect(details.getByRole('button', { name: 'Скачать PDF' })).toHaveCount(0)
  const preview = page.waitForResponse('**/api/media/*/preview.json')
  await details.getByRole('button', { name: /Слушать/ }).click()
  expect((await preview).ok()).toBe(true)
  await details.getByRole('button', { name: 'Все файлы' }).click()
  await expect(details.getByRole('button', { name: 'Скачать PDF' })).toBeVisible()
  await expect(details.getByLabel('Позиция')).toBeDisabled()
  const full = page.waitForResponse('**/api/media/*/full.json')
  await details.getByRole('button', { name: /Слушать/ }).click()
  expect((await full).ok()).toBe(true)
  await details.getByRole('button', { name: 'Закрыть' }).click()
  const reject = entry.getByRole('button', { name: 'Отклонить' })
  await reject.click()
  await entry.getByLabel('Причина для продавца').fill('Проверьте педаль')
  await reject.click()
  await expect(page.getByRole('status')).toContainText('Возвращено продавцу')
  await unlink()

  await signIn(page, 'seller')
  await expect(entry.getByText('Проверьте педаль', { exact: true })).toBeVisible()
  await upload()
  await submit()
  await unlink()

  await signIn(page, 'moderator')
  await entry.getByText('История решений').click()
  await expect(entry.getByRole('listitem').filter({ hasText: 'Проверьте педаль' })).toBeVisible()
  await entry.getByRole('button', { name: 'Одобрить' }).click()
  await entry.getByRole('button', { name: 'Опубликовать' }).click()
  await expect(page.getByRole('status')).toContainText('В продаже')
  const search = async () => (await page.request.get('/api/scores', { params: { q: title } })).json()
  await expect(await search()).toMatchObject({
    total: 1,
    items: [{ title, price: 24575, level: 2, cover: 36, tonality: 'Am', genres: ['study', 'dramatic'] }],
  })
  await unlink()
  await signIn(page, 'seller')
  await entry.getByRole('button', { name: 'Аранжировка', exact: true }).click()
  await expect(page.getByLabel('Название')).toHaveValue(title)
  await expect(page.getByLabel('Название')).not.toBeEditable()
  await expect(page.getByLabel('Сложность')).toHaveValue('1')
  await expect(key).toHaveValue('')
  await key.selectOption('C#')
  await expect(page.getByRole('option', { name: 'Средний' })).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: 'Драма' })).toBeChecked()
  await page.getByRole('checkbox', { name: /есть права/ }).check()
  await save.click()
  await expect(entry).toHaveCount(2)
  await expect(entry.getByText('Черновик', { exact: true })).toBeVisible()
  await expect(await search()).toMatchObject({ total: 1, items: [{ level: 2 }] })
  await unlink()
  await signIn(page, 'moderator')
  await page.getByRole('button', { name: /В продаже/ }).click()
  const unlist = entry.getByRole('button', { name: 'Снять с продажи' })
  await unlist.click()
  await entry.getByLabel('Причина для продавца').fill('Проверка завершена')
  await unlist.click()
  await expect(page.getByRole('status')).toContainText('Снято с продажи')
  await expect(await search()).toMatchObject({ total: 0 })
})

test('Кабинет загружается по запросу и восстанавливается после обрыва', async ({ page }) => {
  const data = { email: 'seller@piano.test', password: 'piano-demo' }
  expect((await page.request.post('/api/login', { data })).ok()).toBe(true)
  // Block the whole outage, including any modulepreload retry before import.
  let offline = true
  let attempts = 0
  await page.route(/\/(?:assets\/Studio-[^/]+\.js|src\/studio\/Studio\.tsx)(?:\?.*)?$/, (route) => {
    attempts++
    return offline ? route.abort() : route.continue()
  })
  await page.goto('/journal/door')
  await expect(page.getByRole('heading', { name: 'Кто за дверью?' })).toBeVisible()
  expect(attempts).toBe(0)
  await page.goto('/studio')
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить кабинет')
  expect(attempts).toBeGreaterThan(0)
  const before = attempts
  offline = false
  await page.getByRole('button', { name: 'Обновить страницу' }).click()
  await expect(page.getByRole('heading', { name: 'Кабинет продавца' })).toBeVisible()
  expect(attempts).toBeGreaterThan(before)
})
