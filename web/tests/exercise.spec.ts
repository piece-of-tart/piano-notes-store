import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'
import { instrument, peak } from './audio'

const id = demoId(103)
const key = practiceKey('guest', id)
const target = '/?score=' + id
const hash = '#exercise=1.' + id + '.62500.71389.75.left'
const settings = { start: 62500, end: 71389, speed: 0.75, hand: 'left' }
const region = { name: 'Упражнение по ссылке' }

test('Ссылка на упражнение · передача между браузерами без личной заметки, явная замена и пауза', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto('/practice')
  await page.evaluate(
    ({ key, settings, id }) => {
      localStorage.setItem(key, JSON.stringify({ ...settings, updatedAt: 12345 }))
      localStorage.setItem(
        'pianoforma.study.guest.' + id,
        JSON.stringify({ played: false, note: 'Проверить аппликатуру' }),
      )
    },
    { key, settings, id },
  )
  await page.goto(target + '&q=grieg')
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  const modal = page.getByRole('dialog')
  await modal.getByRole('button', { name: 'Скопировать упражнение' }).click()
  const url = await modal.getByLabel('Ссылка на упражнение').inputValue()
  expect(url).toBe(new URL(page.url()).origin + target + hash)
  await modal.getByRole('button', { name: 'Скопировать ссылку' }).click()
  expect(await modal.getByLabel('Ссылка на пьесу').inputValue()).toBe(url.split('#')[0])
  const student = await browser.newPage({ baseURL, viewport: page.viewportSize() })
  try {
    await instrument(student)
    const previous = JSON.stringify({ start: 2000, end: 5000, speed: 1, hand: 'right' })
    await student.goto('/')
    await student.evaluate(({ key, previous }) => localStorage.setItem(key, previous), { key, previous })
    let loads = 0
    student.on('request', (req) => {
      if (req.url().endsWith('/full.json')) loads++
    })
    await student.goto(url)
    const received = student.getByRole('region', region)
    await expect(received).toContainText('Средний')
    await expect(received).toContainText('Левая рука')
    await expect(received).toContainText('0,75×')
    await expect(student.getByRole('img', { name: 'Страница 2 из 4' })).toBeVisible({ timeout: 15000 })
    const saved = () => student.evaluate((key) => localStorage.getItem(key), key)
    expect(await saved()).toBe(previous)
    expect(loads).toBe(0)
    await received.getByRole('button', { name: 'Попробовать упражнение' }).click()
    await expect.poll(() => peak(student)).toBeGreaterThan(0.001)
    await expect(student.getByLabel('Позиция')).toHaveAttribute('min', '62500')
    await expect(student.getByLabel('Позиция')).toHaveAttribute('max', '71389')
    await expect(student.getByRole('button', { name: 'Левая', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await received.getByRole('button', { name: 'Пауза' }).click()
    await student.getByLabel('Скорость').selectOption('0.5')
    await student.getByRole('button', { name: 'Правая', exact: true }).click()
    await expect(received).toContainText('Правая рука')
    expect(await saved()).toBe(previous)
    await received.getByRole('button', { name: 'Заменить мой повтор' }).click()
    await expect(received.getByRole('status')).toContainText('В занятиях')
    const kept = JSON.parse((await saved())!)
    expect(kept).toMatchObject({ ...settings, speed: 0.5, hand: 'right' })
    expect(kept).not.toHaveProperty('example')
    await expect.poll(() => peak(student)).toBe(0)
    await received.getByRole('button', { name: 'Закрыть упражнение' }).click()
    await expect(received).toHaveCount(0)
    await expect(student).toHaveURL(target)
    const personal = student.getByRole('group', { name: 'Занятие' })
    await expect(personal).toContainText('Правая рука')
    await expect(personal).toContainText('0,5×')
    await student.goto('/practice')
    await expect(student.getByRole('region', { name: 'Разучиваю' })).toContainText('Правая рука')
    await expect(student.getByText('Проверить аппликатуру')).toHaveCount(0)
    expect(loads).toBe(1)
  } finally {
    await student.close()
  }
})

test('Упражнение из ссылки не переходит в другую аранжировку и не запускается при ошибке', async ({
  page,
}) => {
  await page.goto(target + hash)
  const modal = page.getByRole('dialog')
  const received = modal.getByRole('region', region)
  const levels = modal.getByRole('group', { name: 'Сложность аранжировки' })
  await expect(received).toBeVisible()
  await levels.getByRole('button', { name: 'Начальный' }).click()
  await expect(levels.getByRole('button', { name: 'Начальный' })).toHaveAttribute('aria-pressed', 'true')
  await expect(received).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('')
  await levels.getByRole('button', { name: 'Средний' }).click()
  await expect(levels.getByRole('button', { name: 'Средний' })).toHaveAttribute('aria-pressed', 'true')
  await expect(received).toHaveCount(0)
  await page.goto('/?score=' + demoId(102) + hash)
  await expect(received).toContainText('Параметры упражнения не подходят')
  await expect(received.getByRole('button', { name: 'Попробовать упражнение' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL('/')
  await page.goto(target + hash.replace('.75.', '.500.'))
  await expect(received).toContainText('Параметры упражнения не подходят')
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBeNull()
})
