import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'
import { instrument, peak } from './audio'

const id = demoId(106)
const key = practiceKey('guest', id)
const target = '/?score=' + id
const link = target + '#lesson=1.' + id + '.0.5143.50.left~5143.10286.75.right~2571.7714.75.both'
const plan = (page: Page) => page.getByRole('region', { name: 'План урока' })
const hand = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Какую партию слушать' }).getByRole('button', { name, exact: true })
const saved = (page: Page) => page.evaluate((k) => localStorage.getItem(k), key)

test('Педагог · собрать три шага из границ, изменить порядок и скопировать на телефоне', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await page.goto('/?collection=first-minuets&score=' + id)
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  const dialog = page.getByRole('dialog')
  const builder = dialog.getByRole('group', { name: 'Составить план урока' })
  const add = builder.getByRole('button', { name: 'Добавить в план урока' })
  const copy = builder.getByRole('button', { name: 'Скопировать план урока' })
  await dialog.getByRole('button', { name: 'Разучить фрагмент' }).click()
  const start = dialog.getByLabel('Начало фрагмента')
  const end = dialog.getByLabel('Конец фрагмента')
  await end.fill('5143')
  await dialog.getByLabel('Скорость').selectOption('0.5')
  await hand(page, 'Левая').click()
  await add.press('Enter')
  await expect(builder.getByRole('button', { name: 'Уже в плане' })).toBeDisabled()
  await expect(copy).toHaveCount(0)
  await end.fill('7714')
  await start.fill('2571')
  await dialog.getByLabel('Скорость').selectOption('0.75')
  await hand(page, 'Обе руки').click()
  await add.press('Enter')
  await expect(copy).toBeVisible()
  await end.fill('10286')
  await start.fill('5143')
  await hand(page, 'Правая').click()
  await add.press('Enter')
  await expect(add).toHaveCount(0)
  await builder.getByRole('button', { name: 'Поднять шаг 3' }).press('Enter')
  await expect(builder.getByRole('listitem')).toHaveText([/Такты 1–4/, /Такты 5–8/, /Такты 3–6/])
  await copy.click()
  const field = builder.getByLabel('Ссылка на план урока')
  await expect(field).toHaveValue(new URL(page.url()).origin + link)
  await expect(field).toHaveAttribute('readonly', '')
  await expect(field).toHaveAttribute('inputmode', 'none')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await builder.getByRole('button', { name: 'Удалить шаг 2' }).click()
  await expect(field).toHaveCount(0)
  await expect(builder.getByRole('listitem')).toHaveCount(2)
  await expect(copy).toBeVisible()
  expect(await saved(page)).toBeNull()
  await page.keyboard.press('Escape')
  await page.goto(target)
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(builder).toHaveCount(0)
})

test('Ученик · выбрать другой шаг без запуска и сохранить только нужный повтор', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await instrument(page)
  const prior = JSON.stringify({ start: 20000, end: 23500, speed: 1, hand: 'right' })
  await page.addInitScript(({ key, prior }) => localStorage.setItem(key, prior), { key, prior })
  let audio = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/full.json')) audio++
  })
  await page.goto(link)
  const lesson = plan(page)
  const choices = lesson.getByRole('group', { name: 'Выбрать шаг' }).getByRole('button')
  const bars = page.getByRole('combobox', { name: 'Такты дуэта' })
  const position = page.getByLabel('Позиция', { exact: true })
  await expect(choices).toHaveCount(3)
  await expect(choices.first()).toContainText('Звучит левая')
  await choices.nth(1).press('Enter')
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(bars).toHaveValue('5', { timeout: 15000 })
  await expect(position).toBeDisabled()
  expect(audio).toBe(0)
  await lesson.getByRole('button', { name: 'Слушать шаг 2' }).press('Enter')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await expect(position).toHaveAttribute('min', '5143')
  await expect(position).toHaveAttribute('max', '10286')
  await expect(page.getByLabel('Скорость')).toHaveValue('0.75')
  await expect(hand(page, 'Правая')).toHaveAttribute('aria-pressed', 'true')
  await choices.first().press('Enter')
  await expect(position).toBeDisabled()
  await expect.poll(() => peak(page)).toBeLessThan(0.0001)
  await expect(lesson.getByRole('button', { name: 'Заменить мой повтор' })).toHaveCount(0)
  expect(await saved(page)).toBe(prior)
  await lesson.getByRole('button', { name: 'Слушать шаг 1' }).click()
  await expect(position).toHaveAttribute('max', '5143')
  await expect(hand(page, 'Левая')).toHaveAttribute('aria-pressed', 'true')
  await lesson.getByRole('button', { name: 'Заменить мой повтор' }).click()
  await expect(lesson.getByRole('status')).toContainText('В занятиях')
  expect(JSON.parse((await saved(page))!)).toMatchObject({ start: 0, end: 5143, speed: 0.5, hand: 'left' })
  await lesson.getByRole('button', { name: 'Закрыть план урока' }).click()
  await expect(page).toHaveURL(target)
  await expect(lesson).toHaveCount(0)
  await expect(position).toBeDisabled()
})

test('Шаги плана · переход по страницам, смена уровня и выход с активным личным повтором', async ({
  page,
}) => {
  const score = demoId(103)
  const prior = { start: 0, end: 5500, speed: 1, hand: 'both' }
  await page.addInitScript(({ key, prior }) => localStorage.setItem(key, JSON.stringify(prior)), {
    key: practiceKey('guest', score),
    prior,
  })
  await page.goto('/?score=' + score + '#lesson=1.' + score + '.62500.71389.75.left~0.8000.50.right')
  const lesson = plan(page)
  await expect(page.getByRole('img', { name: 'Страница 2 из 4' })).toBeVisible({ timeout: 15000 })
  await lesson.getByRole('button', { name: /Звучит правая/ }).click()
  await expect(page.getByRole('img', { name: 'Страница 1 из 4' })).toBeVisible()
  await page
    .getByRole('group', { name: 'Занятие', exact: true })
    .getByRole('button', { name: /Продолжить занятие/ })
    .click()
  const position = page.getByLabel('Позиция', { exact: true })
  await expect(position).toHaveAttribute('max', '5500')
  await lesson.getByRole('button', { name: 'Закрыть план урока' }).click()
  await expect(position).toHaveAttribute('max', '5500')
  await page.goto(link.replaceAll(id, score))
  await expect(plan(page)).toBeVisible()
  const levels = page.getByRole('group', { name: 'Сложность аранжировки' })
  await levels.getByRole('button', { name: 'Начальный' }).click()
  await expect(levels.getByRole('button', { name: 'Начальный' })).toHaveAttribute('aria-pressed', 'true')
  await expect(plan(page)).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('')
})

test('Ошибочные и платные планы не запускают упражнения и не выдают закрытые файлы', async ({ page }) => {
  const files: string[] = []
  page.on('request', (request) => {
    if (/\/(pdf|midi|full\.json)$/.test(request.url())) files.push(request.url())
  })
  await page.goto(link.replaceAll(id, demoId(1)))
  await expect(plan(page)).toContainText('План не подходит')
  await expect(plan(page).getByRole('button')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Купить ноты' })).toBeEnabled()
  expect(files).toEqual([])
  await page.goto(link.replace('10286', '5144'))
  await expect(plan(page)).toContainText('План не подходит')
  await expect(plan(page).getByRole('button')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL('/')
})
