import { randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import { cleanupOptions, moderator, test } from './cleanup'
import type { Schema } from '../src/shared'
import { demoId } from '../src/collections'

async function signIn(page: Page, role = 'moderator') {
  const response = await page.request.post('/api/login', {
    data: { email: role + '@piano.test', password: 'piano-demo' },
  })
  expect(response.ok()).toBe(true)
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function fits(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

async function selectCover(page: Page) {
  await button(page, 'Выбрать изображение').click()
  const dialog = page.getByRole('dialog', { name: 'Выбор изображения' })
  await dialog.getByLabel('Тип изображения').selectOption('cover')
  await dialog.getByLabel('Поиск изображений').fill('Обложка 12')
  await dialog.getByRole('button', { name: 'Обложка 12', exact: true }).click()
  await dialog.getByRole('button', { name: 'Выбрать изображение', exact: true }).click()
}

test('Продавцу доступны только готовые обложки, редакция закрыта', async ({ page }) => {
  await signIn(page, 'seller')
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Раздел недоступен' })).toBeVisible()
  expect((await page.request.get('/api/editorial?all=true')).status()).toBe(403)
  expect((await page.request.get('/api/assets')).status()).toBe(403)
  const covers: Schema['Asset'][] = await (await page.request.get('/api/assets/covers')).json()
  expect(covers.length).toBeGreaterThanOrEqual(36)
  for (const item of covers) expect(item).toMatchObject({ status: 'ready', kind: 'cover', uses: [] })
})

test('Нет материалов или редакция недоступна — каталог по-прежнему открывается', async ({ page }) => {
  await page.route('**/api/editorial', (route) => route.abort(), { times: 1 })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить материалы редакции')
  await button(page, 'Открыть без материалов').click()
  await expect(page.getByRole('article').first()).toBeVisible()
  await expect(page.getByRole('region', { name: 'Подборки' })).toHaveCount(0)
  await page.route('**/api/editorial', (route) => route.fulfill({ json: { items: [], guideData: {} } }))
  await page.goto('/journal')
  await expect(page.getByText('В журнале пока нет статей.')).toBeVisible()
  await page.goto('/practice')
  await expect(
    page.getByText('Сохраните повтор, заметку или закладку в нотах, чтобы вернуться к пьесе здесь.'),
  ).toBeVisible()
  await expect(button(page, 'Попробовать менуэты')).toHaveCount(0)
})

test('Редакция · обрезка, обработка, описание, поиск и восстановление обложки', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin')
  const name = 'Обложка ' + randomUUID()
  await button(page, 'Загрузить изображение').click()
  const file = page.getByLabel('Файл изображения')
  await file.setInputFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('text') })
  await expect(page.getByRole('alert')).toContainText('JPEG, PNG или WebP')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 320
    const context = canvas.getContext('2d')!
    context.fillStyle = '#17564a'
    context.fillRect(0, 0, 480, 320)
    return canvas.toDataURL().split(',')[1]
  })
  await file.setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await page.getByLabel('Пропорции').selectOption('1')
  await expect(page.getByLabel('Предпросмотр изображения')).toHaveJSProperty('width', 320)
  await page.getByLabel('Название изображения').fill(name)
  await page.getByLabel('Тип изображения').selectOption('cover')
  await page.getByLabel('Альтернативный текст').fill('Зелёный квадрат')
  await fits(page)
  const uploaded = page.waitForResponse('**/api/assets')
  await button(page, 'Загрузить').click()
  const asset: Schema['Asset'] = await (await uploaded).json()
  await expect(page.getByRole('img', { name: 'Зелёный квадрат' })).toHaveJSProperty('naturalWidth', 320, {
    timeout: 20000,
  })
  await page.getByLabel('Альтернативный текст').fill('Тёмно-зелёный квадрат')
  await button(page, 'Сохранить описание').click()
  await expect(page.getByText('Описание сохранено.')).toBeVisible()
  await button(page, 'В корзину').click()
  await button(page, 'Переместить').click()
  await button(page, 'Корзина').click()
  await page.getByLabel('Поиск изображений').fill(name)
  await button(page, name).click()
  await button(page, 'Восстановить').click()
  await expect(page.getByRole('heading', { name: 'Корзина' })).toBeVisible()
  await expect(button(page, name)).toHaveCount(0)
  await button(page, 'К изображениям').click()
  await button(page, name).click()
  await expect(page.getByRole('img', { name: 'Тёмно-зелёный квадрат' })).toBeVisible()
  await fits(page)
  expect((await page.request.post('/api/logout')).ok()).toBe(true)
  await signIn(page, 'seller')
  await page.goto('/studio')
  await button(page, 'Добавить ноты').click()
  await page.getByLabel('Поиск обложки').fill(name)
  const cover = page.getByRole('radio', { name: 'Обложка ' + asset.id, exact: true })
  await cover.check()
  await expect(cover).toBeChecked()
  await expect(page.locator('.studio-cover-preview img')).toHaveAttribute(
    'src',
    '/media/images/' + asset.id + '/small',
  )
})

test('Редакция · публикация статьи, правка, откат и архив без пересборки', async ({ page, onFailure }) => {
  await signIn(page)
  const slug = 'test-' + randomUUID()
  const title = 'Статья ' + slug
  const story = (name: string) =>
    page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) })
  await page.goto('/admin?tab=article')
  await button(page, 'Добавить').click()
  await page.getByLabel('Название', { exact: true }).fill(title)
  await page.getByLabel('Адрес', { exact: true }).fill(slug)
  await selectCover(page)
  await page.getByLabel('Поиск изданий').fill('Сады Киото')
  await page.getByRole('button', { name: /Добавить — Сады Киото/ }).click()
  await page.getByLabel('Описание иллюстрации').fill('Обложка статьи')
  await page.getByLabel('Вступление').fill('Вступление к статье')
  await page.getByLabel('Подпись к списку нот').fill('Издание к статье')
  await page.getByLabel('Заголовок раздела').fill('Первый раздел')
  await page.getByLabel(/Текст раздела/).fill('Абзац один.\nАбзац два.')
  await fits(page)
  onFailure(moderator, async (request) => {
    // The failed step may have saved a new revision before losing its response.
    const response = await request.get('/api/editorial', cleanupOptions)
    const { items }: { items: Schema['EditorialEntry'][] } = await response.json()
    const article = items.find((item) => item.kind === 'article' && item.slug === slug)
    if (article) {
      await request.post('/api/editorial', {
        ...cleanupOptions,
        data: { ...article, assetKind: undefined, archived: true },
      })
    }
  })
  await button(page, 'Опубликовать').click()
  await expect(story(title)).toContainText('версия 1')
  await page.goto('/journal/' + slug)
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.getByText('Абзац два.')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Обложка статьи' })).toHaveAttribute(
    'src',
    '/media/images/12/large',
  )
  await page.goto('/admin?tab=article&slug=' + slug)
  const updated = title + ' новое'
  await page.getByLabel('Название', { exact: true }).fill(updated)
  await button(page, 'Сохранить изменения').click()
  await story(updated).getByRole('button', { name: 'Откатить' }).click()
  await button(page, 'Подтвердить').click()
  await expect(story(title)).toContainText('версия 3')
  await story(title).getByRole('button', { name: 'В архив' }).click()
  await button(page, 'Подтвердить').click()
  await expect(page.getByText('Сохранено · ' + title + ' · версия 4')).toBeVisible()
  await page.goto('/journal/' + slug)
  await expect(page.getByRole('heading', { name: 'Статья не найдена' })).toBeVisible()
})

test('Редакция · обложка опубликованного издания с контролем предыдущего значения', async ({ page }) => {
  await signIn(page)
  const id = demoId(2)
  const current = async (): Promise<Schema['Score']> => (await page.request.get('/api/scores/' + id)).json()
  const { cover } = await current()
  const next = cover === 5 ? 7 : 5
  await page.goto('/admin?tab=catalog&id=' + id)
  await button(page, 'Заменить изображение').click()
  const picker = page.getByRole('dialog')
  await picker.getByLabel('Поиск изображений').fill('Обложка ' + next)
  await picker.getByRole('button', { name: 'Обложка ' + next, exact: true }).click()
  await picker.getByRole('button', { name: 'Выбрать изображение' }).click()
  try {
    await button(page, 'Сохранить обложку').click()
    await expect(page.getByText('Обложка обновлена.')).toBeVisible()
    expect((await current()).cover).toBe(next)
    await page.goto('/?q=Сады+Киото')
    await expect(page.locator('.score .art')).toHaveAttribute('src', '/media/images/' + next + '/small')
  } finally {
    if ((await current()).cover === next) {
      expect(
        (
          await page.request.post('/api/editorial/scores/' + id, { data: { cover, previousCover: next } })
        ).ok(),
      ).toBe(true)
    }
  }
})

test('Редакция · конфликт версий сохраняет правки в форме и последнюю опубликованную подборку', async ({
  page,
}) => {
  await signIn(page)
  const slug = 'test-' + randomUUID()
  const draft = {
    kind: 'collection',
    slug,
    title: 'Подборка ' + slug,
    assetId: 12,
    position: 100,
    archived: false,
    revision: 0,
    body: { caption: 'Подзаголовок', description: 'Описание', editions: [2, 1] },
  }
  const created = await page.request.post('/api/editorial', { data: draft })
  expect(created.ok()).toBe(true)
  let current = await created.json()
  try {
    await page.goto('/admin?tab=collection&slug=' + slug)
    const field = page.getByRole('textbox', { name: 'Описание', exact: true })
    await field.fill('Правка, которую нельзя потерять')
    const edited = await page.request.post('/api/editorial', {
      data: { ...current, title: 'Другой заголовок' },
    })
    expect(edited.ok()).toBe(true)
    current = await edited.json()
    const response = page.waitForResponse('**/api/editorial')
    await button(page, 'Сохранить изменения').click()
    expect((await response).status()).toBe(409)
    await expect(page.getByRole('alert')).toContainText('публикация уже изменена')
    await expect(field).toHaveValue('Правка, которую нельзя потерять')
    await page.goto('/?collection=' + slug)
    await expect(page.getByRole('heading', { name: 'Другой заголовок' })).toBeVisible()
    await expect(page.getByRole('article')).toHaveCount(2)
    await expect(page.getByRole('article').first()).toContainText('Сады Киото')
  } finally {
    const archived = await page.request.post('/api/editorial', { data: { ...current, archived: true } })
    expect(archived.ok()).toBe(true)
  }
})
