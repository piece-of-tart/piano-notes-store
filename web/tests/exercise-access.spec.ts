import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'
import { instrument, peak } from './audio'

test('Упражнение по ссылке · гость слышит превью, владелец после входа пробует повтор без автосохранения', async ({
  page,
}) => {
  const id = demoId(1)
  const data = { name: 'Мира', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const registration = await page.request.post('/api/register', { data })
  expect(registration.ok()).toBe(true)
  const owner = (await registration.json()).id as string
  const order = await page.request.post('/api/orders', { data: { scoreId: id, key: randomUUID() } })
  expect(order.ok()).toBe(true)
  const payment = await page.request.post('/api/orders/' + (await order.json()).id + '/simulate', {
    data: { status: 'paid' },
  })
  expect((await payment.json()).status).toBe('paid')
  expect((await page.request.post('/api/logout')).ok()).toBe(true)

  await instrument(page)
  const media = '/api/media/' + id + '/'
  const protectedFiles: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if ([media + 'full.json', media + 'pdf', media + 'midi'].includes(path)) protectedFiles.push(path)
  })
  const link = '/?score=' + id + '#exercise=1.' + id + '.0.4000.75.both'
  await page.goto(link)
  const dialog = page.getByRole('dialog')
  const exercise = dialog.getByRole('region', { name: 'Упражнение по ссылке' })
  const start = exercise.getByRole('button', { name: 'Попробовать упражнение' })
  const position = dialog.getByLabel('Позиция', { exact: true })
  await expect(exercise).toContainText('Для упражнения нужны полные ноты.')
  await expect(start).toHaveCount(0)
  const preview = page.waitForResponse('**' + media + 'preview.json')
  await dialog.getByRole('button', { name: /Слушать —/ }).click()
  expect((await preview).ok()).toBe(true)
  await expect(position).toBeEnabled()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await exercise.getByRole('button', { name: 'Войти в аккаунт' }).click()
  await dialog.getByLabel('Электронная почта').fill(data.email)
  await dialog.getByLabel('Пароль').fill(data.password)
  expect(protectedFiles).toEqual([])
  await dialog.getByRole('button', { name: 'Войти', exact: true }).click()

  await expect(start).toBeVisible()
  await expect(page).toHaveURL(link)
  await expect(position).toBeDisabled()
  expect(protectedFiles).not.toContain(media + 'full.json')
  const full = page.waitForResponse('**' + media + 'full.json')
  await start.click()
  expect((await full).ok()).toBe(true)
  await expect(position).toHaveAttribute('min', '0')
  await expect(position).toHaveAttribute('max', '4000')
  await expect(dialog.getByLabel('Скорость')).toHaveValue('0.75')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  const saved = (account: string) =>
    page.evaluate((key) => localStorage.getItem(key), practiceKey(account, id))
  expect(await saved('guest')).toBeNull()
  expect(await saved(owner)).toBeNull()
  await exercise.getByRole('button', { name: 'Сохранить для занятия' }).click()
  await expect
    .poll(async () => JSON.parse((await saved(owner)) ?? 'null'))
    .toMatchObject({ start: 0, end: 4000, speed: 0.75 })
  expect(await saved('guest')).toBeNull()
})

test('Упражнение по ссылке · новый покупатель возвращается к тому же повтору после тестовой оплаты', async ({
  page,
}) => {
  const id = demoId(2)
  const data = { name: 'Пётр', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const registration = await page.request.post('/api/register', { data })
  expect(registration.ok()).toBe(true)
  const owner = (await registration.json()).id as string
  const hash = '#exercise=1.' + id + '.1000.6200.50.both'
  const exercise = page.getByRole('region', { name: 'Упражнение по ссылке' })
  await page.goto('/?score=' + id + hash)
  await expect(exercise).toContainText('Для упражнения нужны полные ноты.')
  await page.getByRole('button', { name: 'Купить ноты' }).click()
  const pay = page.getByRole('button', { name: 'Подтвердить оплату' })
  await expect(pay).toBeVisible()
  expect(new URL(page.url()).hash).toBe(hash)
  await page.reload()
  await pay.click()
  await page.getByRole('button', { name: 'Открыть ноты' }).click()
  await expect(page).toHaveURL('/library?score=' + id + hash)
  await expect(exercise).toContainText('0,5×')
  await expect(exercise.getByRole('button', { name: 'Попробовать упражнение' })).toBeVisible()
  await expect(page.getByRole('dialog').getByLabel('Позиция')).toBeDisabled()
  expect(await page.evaluate((key) => localStorage.getItem(key), practiceKey(owner, id))).toBeNull()
})
