import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'

const id = demoId(103)
const title = 'В пещере горного короля'
const feedback = 'Сообщить об ошибке'

test('Замечания · регистрация сохраняет указанную страницу и время без автоотправки', async ({ page }) => {
  const sent: { path: string; data: unknown }[] = []
  let playback = 0
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (req.method() === 'POST' && path.endsWith('/corrections'))
      sent.push({ path, data: req.postDataJSON() })
    if (path.endsWith('/full.json')) playback++
  })
  await page.goto('/?score=' + id)
  const detail = page.getByRole('dialog', { name: title })
  const notes = (n: number) => detail.getByRole('img', { name: 'Страница ' + n + ' из 4' })
  const auth = page.getByRole('dialog', { name: 'Аккаунт' })
  const report = page.getByRole('dialog', { name: feedback })
  await expect(notes(1)).toBeVisible({ timeout: 15000 })
  const player = detail.getByRole('region', { name: 'MIDI-плеер' })
  await player.getByRole('button', { name: /Слушать —/ }).click()
  await expect(player.getByLabel('Позиция')).toBeEnabled({ timeout: 15000 })
  await player.getByRole('button', { name: /Пауза —/ }).click()
  await player.getByLabel('Позиция').fill('115833')
  await expect(notes(3)).toBeVisible()
  await detail.getByLabel('Перейти на страницу').selectOption('2')
  await expect(notes(2)).toBeVisible()
  await detail.getByRole('button', { name: feedback }).click()
  await expect(auth).toContainText('Место в нотах сохранено')
  await auth.getByRole('button', { name: 'Создать аккаунт' }).click()
  await auth.getByLabel('Имя').fill('Пётр')
  await auth.getByLabel('Электронная почта').fill(randomUUID() + '@piano.test')
  await auth.getByLabel('Пароль').fill('piano-demo')
  await auth.getByRole('button', { name: 'Зарегистрироваться' }).click()
  await expect(report).toBeVisible()
  await expect(report).toContainText('Средний уровень')
  await expect(report.getByLabel('Страница')).toHaveValue('2')
  const time = report.getByLabel('Время записи 1:55,833')
  await expect(time).toBeChecked()
  await time.uncheck()
  await report.getByLabel('В чём проблема?').selectOption('legibility')
  await report.getByLabel('Такт').fill('26')
  await report.getByLabel('Такт').press('ArrowLeft')
  expect(sent).toEqual([])
  expect(playback).toBe(1)
  await report.getByRole('button', { name: 'Отправить редактору' }).click()
  const history = page.getByRole('dialog', { name: 'Мои замечания' })
  await expect(history).toContainText('Отправлено редактору')
  expect(sent).toEqual([
    {
      path: '/api/scores/' + id + '/corrections',
      data: { key: expect.any(String), kind: 'legibility', page: 2, bar: 26 },
    },
  ])
  await page.keyboard.press('Escape')
  await expect(history).toHaveCount(0)
  await expect(notes(2)).toBeVisible()
  await detail.getByRole('button', { name: 'Ноты на весь экран' }).click()
  await page.keyboard.press('Escape')
  await expect(report).toHaveCount(0)
  await expect(notes(2)).toBeVisible()
  await detail.getByRole('button', { name: 'Начальный', exact: true }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(102))
  await expect(detail.getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible()
  await expect(detail.getByRole('button', { name: 'Мои замечания' })).toHaveCount(0)
  expect(playback).toBe(1)
})

test('Замечания · отмена входа возвращает к нотам и не открывает чужую форму', async ({ page }) => {
  await page.goto('/?score=' + id)
  const report = page.getByRole('button', { name: feedback })
  await page.getByLabel('Перейти на страницу').selectOption('4')
  const page4 = page.getByRole('img', { name: 'Страница 4 из 4' })
  await expect(page4).toBeVisible()
  await report.click()
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page4).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/?score=' + demoId(1))
  await expect(page.getByRole('img', { name: /Фрагмент нот/ })).toBeVisible()
  await expect(report).toHaveCount(0)
})
