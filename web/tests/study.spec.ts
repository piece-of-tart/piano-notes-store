import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import { instrument, peak } from './audio'

test('Гость возвращается в среднюю версию Грига с четвёртой страницы или с начала своего повтора', async ({
  page,
}) => {
  await instrument(page)
  let tracks = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/full.json')) tracks++
  })
  const id = demoId(103)
  await page.goto('/journal/grieg')
  const excerpt = page.getByRole('complementary', { name: 'Сравнить на слух' })
  await excerpt.getByRole('button', { name: 'Повторять такты 26–29' }).click()
  await excerpt.getByRole('button', { name: 'Открыть ноты среднего уровня' }).click()
  const modal = page.getByRole('dialog')
  const sheet = (n: number) => modal.getByRole('img', { name: 'Страница ' + n + ' из 4' })
  const hands = modal.getByRole('group', { name: 'Какую партию слушать' })
  const speed = modal.getByLabel('Скорость')
  const follow = modal.getByRole('button', { name: 'Листать за музыкой' })
  await expect(sheet(2)).toBeVisible({ timeout: 15000 })
  await speed.selectOption('0.75')
  await hands.getByRole('button', { name: 'Левая' }).click()
  await modal.getByRole('button', { name: 'Сохранить для занятия' }).click()
  await expect(modal.getByRole('button', { name: 'В занятиях' })).toBeVisible()
  await modal.getByLabel('Перейти на страницу').selectOption('4')
  await expect(sheet(4)).toBeVisible()
  await modal.getByRole('button', { name: 'Запомнить страницу' }).click()
  await modal.getByRole('button', { name: 'В занятиях' }).click()
  await expect(page).toHaveURL(/\/practice$/)
  const list = page.getByRole('region', { name: 'Разучиваю' })
  await expect(list).toContainText('Средний')
  await expect(list).toContainText('Левая рука')
  await expect(list).toContainText('0,75×')
  const before = tracks
  await page.reload()
  await list.getByRole('button', { name: 'К закладке · стр. 4' }).click()
  await expect(page).toHaveURL(new RegExp('/practice[?]score=' + id))
  await expect(sheet(4)).toBeVisible({ timeout: 15000 })
  await expect(follow).toHaveAttribute('aria-pressed', 'false')
  expect(tracks).toBe(before)
  await page.keyboard.press('Escape')
  await list.getByRole('button', { name: 'Продолжить повтор' }).click()
  await expect(sheet(2)).toBeVisible()
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  await expect(modal.getByLabel('Позиция')).toHaveAttribute('min', '62500')
  await expect(speed).toHaveValue('0.75')
  await expect(hands.getByRole('button', { name: 'Левая' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await page.goBack()
  await expect(list).toBeVisible()
  await page.goto('/')
  const latest = page.getByRole('button', { name: /Продолжить занятие · Средний/ })
  await expect(latest).toContainText('В пещере горного короля')
  expect(tracks).toBe(before + 1)
  await latest.click()
  await expect(sheet(2)).toBeVisible()
  await expect(speed).toHaveValue('0.75')
  await expect(hands.getByRole('button', { name: 'Левая' })).toHaveAttribute('aria-pressed', 'true')
})

test('Заметка, личный репертуар и подходящая следующая пьеса на 49 клавиш', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pianoforma.instrument', '36-84'))
  await page.goto('/')
  const nav = page.getByRole('navigation').getByRole('button', { name: 'Занятия' })
  await nav.click()
  await page.getByRole('button', { name: 'Попробовать менуэты' }).click()
  const major = 'Менуэт соль мажор, BWV Anh. 114'
  const minor = 'Менуэт соль минор, BWV Anh. 115'
  await page.getByRole('button', { name: major, exact: true }).click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('button', { name: 'Добавить в занятия' }).click()
  await modal.getByRole('button', { name: 'Заметка', exact: true }).click()
  const text = 'Сыграть первые 4 такта без педали'
  await modal.getByLabel('Что повторить в следующий раз').fill(text)
  await modal.getByRole('button', { name: 'Сохранить заметку' }).click()
  await expect(modal.getByText(text)).toBeVisible()
  await page.keyboard.press('Escape')
  await nav.click()
  await page.reload()
  const active = page.getByRole('region', { name: 'Разучиваю' })
  await expect(active).toContainText(text)
  const next = page.getByRole('region', { name: 'Что сыграть дальше' })
  await expect(next).toContainText('C2–C6')
  await expect(next.getByRole('article').first()).toContainText(minor)
  await expect(next).not.toContainText('Сыграть первые')
  await active.getByRole('button', { name: 'Отметить сыгранным' }).click()
  await expect(active).toHaveCount(0)
  await page.getByText('Сыграно · 1', { exact: true }).click()
  await page.getByRole('button', { name: 'Разучивать снова' }).click()
  await expect(active).toContainText(text)
  await next.getByRole('button', { name: minor, exact: true }).click()
  await expect(modal).toContainText(minor)
  await modal.getByRole('button', { name: 'Добавить в занятия' }).click()
  await page.keyboard.press('Escape')
  await expect(active.getByRole('article')).toHaveCount(2)
  await expect(next.getByRole('heading', { name: minor })).toHaveCount(0)
  const entry = active.getByRole('article').filter({ hasText: major })
  await entry.getByRole('button', { name: 'Убрать из занятий' }).click()
  await entry.getByRole('button', { name: 'Отмена' }).click()
  await entry.getByRole('button', { name: 'Убрать из занятий' }).click()
  await entry.getByRole('button', { name: 'Убрать пьесу' }).click()
  await page.reload()
  await expect(active.getByRole('article')).toHaveCount(1)
  await expect(active).toContainText(minor)
  await expect(active).not.toContainText(text)

  await next.getByRole('link', { name: 'Пьесы до минуты на одной странице' }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/')
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
    maxPrice: '0',
    keys: '36-84',
    level: '1',
    complete: 'true',
    maxPages: '1',
    maxDuration: '60',
  })
  await expect(page.getByRole('article').first()).toBeVisible()
})

test('Старые закладки подхватываются и обновляются в соседней вкладке для конкретного уровня', async ({
  page,
  context,
}) => {
  const id = demoId(103)
  await page.goto('/')
  await page.evaluate((id) => localStorage.setItem('pianoforma.bookmark.guest.' + id, '3'), id)
  const other = await context.newPage()
  await other.goto('/practice')
  const list = other.getByRole('region', { name: 'Разучиваю' })
  await expect(list).toContainText('К закладке · стр. 3')
  await page.goto('/?score=' + id)
  const modal = page.getByRole('dialog')
  await modal.getByRole('button', { name: 'Перенести закладку сюда' }).click()
  await expect(list).toContainText('К закладке · стр. 1')
  await modal.getByRole('button', { name: 'Убрать закладку' }).click()
  await expect(other.getByRole('button', { name: 'Попробовать менуэты' })).toBeVisible()
  await other.close()
})

test('Сыгранный фрагмент Грига · в следующей версии видна недостающая клавиша и нет чужого повтора', async ({
  page,
}) => {
  // A seller may credit just the arranger, with no editorial prefix in the name.
  await page.route(
    (url) => url.pathname === '/api/scores' && url.searchParams.get('ids') === demoId(102),
    async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      data.items[0].arranger = 'Мария Примерова'
      await route.fulfill({ response, json: data })
    },
  )
  await page.addInitScript((id) => {
    localStorage.setItem('pianoforma.instrument', '36-96')
    localStorage.setItem('pianoforma.practice.guest.' + id, JSON.stringify({ speed: 1, start: 0, end: 5000 }))
  }, demoId(102))
  await page.goto('/practice')
  await expect(page.getByRole('region', { name: 'Разучиваю' })).toContainText(
    'Учебный фрагмент · Мария Примерова',
  )
  await page.getByRole('button', { name: 'Отметить сыгранным' }).click()
  const next = page.getByRole('region', { name: 'Следующий уровень' })
  await expect(next).toContainText('Средний · Полная учебная версия')
  await expect(next).toContainText('Не хватает си (B1)')
  await expect(next).toContainText('C2–C7')
  await next.getByRole('button', { name: 'Посмотреть версию' }).click()
  await expect(page).toHaveURL(new RegExp(demoId(103)))
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('button', { name: 'Средний', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(modal.getByRole('button', { name: 'Разучить фрагмент' })).toBeVisible()
  await expect(modal.getByRole('img', { name: 'Страница 1 из 4' })).toBeVisible()
  await modal.getByRole('button', { name: 'Добавить в занятия' }).click()
  await page.goBack()
  await expect(page.getByRole('region', { name: 'Разучиваю' })).toContainText('Полная учебная версия')
  await expect(next).toHaveCount(0)
  await expect(page.getByText('Сыграно · 1', { exact: true })).toBeVisible()
})

test('Прогресс в сборнике привязан к конкретным изданиям и сохраняет порядок программы', async ({ page }) => {
  await page.goto('/practice')
  await page.evaluate(
    (ids) => {
      for (const id of ids)
        localStorage.setItem('pianoforma.study.guest.' + id, JSON.stringify({ played: true, note: '' }))
    },
    [demoId(108), demoId(102)],
  )
  await page.goto('/?collection=peer-gynt')
  await expect(page.getByRole('article')).toHaveCount(2)
  const progress = page.getByRole('region', { name: 'Прогресс в сборнике' })
  await expect(progress).toHaveCount(0)
  await page.goto('/?collection=first-minuets&sort=asc')
  await expect(progress).toContainText('Сыграно 1 из 3')
  await progress.getByRole('button', { name: /Дальше · Менуэт соль мажор/ }).click()
  await expect(page).toHaveURL(new RegExp(demoId(106)))
  await page.goBack()
  await expect(progress).toBeVisible()
  await page.getByLabel('Сложность', { exact: true }).selectOption('2')
  await expect(progress).toHaveCount(0)
})

test('Соседняя вкладка может добавить пьесу и снять повтор, не потеряв черновик заметки', async ({
  page,
  context,
}) => {
  const id = demoId(106)
  const key = 'pianoforma.practice.guest.' + id
  await page.goto('/practice')
  await page.evaluate(
    (key) => localStorage.setItem(key, JSON.stringify({ speed: 1, start: 0, end: 5000 })),
    key,
  )
  await page.reload()
  const active = page.getByRole('region', { name: 'Разучиваю' })
  await active.getByRole('button', { name: 'Заметка' }).click()
  const note = active.getByRole('textbox')
  await note.fill('Мой черновик')
  const other = await context.newPage()
  await other.goto('/?score=' + id)
  const dialog = other.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: /Продолжить занятие/ })).toBeVisible()
  await other.evaluate((id) => localStorage.setItem('pianoforma.bookmark.guest.' + id, '1'), demoId(107))
  await expect(active.getByRole('article')).toHaveCount(2)
  await expect(note).toHaveValue('Мой черновик')
  await active.getByRole('button', { name: 'Сохранить заметку' }).click()
  await expect(dialog.getByText('Мой черновик')).toBeVisible()
  await page.evaluate((key) => localStorage.removeItem(key), key)
  await expect(dialog.getByRole('button', { name: 'Разучить фрагмент' })).toBeVisible()
  await other.close()
})

test('Ошибка чтения не затирает заметку при смене статуса занятия', async ({ page }) => {
  const key = 'pianoforma.study.guest.' + demoId(106)
  await page.goto('/practice')
  const stored = JSON.stringify({ played: false, note: 'Проверить аппликатуру' })
  await page.evaluate(({ key, stored }) => localStorage.setItem(key, stored), { key, stored })
  await page.reload()
  const active = page.getByRole('region', { name: 'Разучиваю' })
  await expect(active).toContainText('Проверить аппликатуру')
  await page.evaluate((key) => {
    const read = Storage.prototype.getItem
    Storage.prototype.getItem = function (k) {
      if (k === key) throw new DOMException('Denied', 'SecurityError')
      return read.call(this, k)
    }
  }, key)
  await active.getByRole('button', { name: 'Отметить сыгранным' }).click()
  await expect(active.getByRole('alert')).toContainText('Не удалось сохранить')
  await page.reload()
  await expect(active).toContainText('Проверить аппликатуру')
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(stored)
})
