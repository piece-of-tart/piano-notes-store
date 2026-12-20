import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import { guides } from '../test-support/seed'
import { practiceKey } from '../src/player/practice'
import { instrument, peak } from './audio'
const pairs = guides.techniques

test('Все 12 демопьес · бесплатный приём открывается без автозапуска и закрывается обратно к цене', async ({
  page,
}) => {
  const played: string[] = []
  const orders: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname.endsWith('/full.json') || url.pathname.endsWith('/preview.json')) played.push(req.url())
    if (url.pathname === '/api/orders' && req.method() === 'POST') orders.push(req.url())
  })
  expect(pairs).toHaveLength(12)
  const modal = page.getByRole('dialog')
  const go = modal.getByRole('button', { name: /Попробовать приём бесплатно/ })
  for (const trial of pairs) {
    const paid = '/?score=' + demoId(trial.number)
    await page.goto(paid)
    await expect(go).toBeVisible()
    const title = await modal.getAttribute('aria-label')
    const cost = await modal.locator('.deal strong').innerText()
    await go.click()
    const cue = page.getByRole('region', {
      name: 'Проба за инструментом · такты ' + trial.from + '–' + trial.to,
    })
    await expect(cue).toContainText(trial.tip)
    await expect(page).toHaveURL(
      '/?score=' +
        demoId(trial.source) +
        '#exercise=1.' +
        [demoId(trial.source), trial.start, trial.end, trial.speed * 100, 'both'].join('.'),
    )
    await expect(modal.getByRole('button', { name: 'Скачать PDF' })).toBeVisible()
    await expect(modal.getByRole('button', { name: 'Купить ноты' })).toHaveCount(0)
    await expect(go).toHaveCount(0)
    await cue.getByRole('button', { name: 'К пьесе «' + title + '»' }).click()
    await expect(page).toHaveURL(paid)
    await expect(go).toBeVisible()
    await expect(modal.locator('.deal strong')).toHaveText(cost)
    await expect(modal.getByRole('button', { name: 'Купить ноты' })).toBeEnabled()
  }
  expect(played).toEqual([])
  expect(orders).toEqual([])
})

test('Упражнение Грига · вторая страница, две руки, границы повтора и возврат в фильтр', async ({ page }) => {
  await instrument(page)
  const id = demoId(103)
  const previous = JSON.stringify({ start: 2000, end: 5000, speed: 1, hand: 'left' })
  const key = practiceKey('guest', id)
  const paid = demoId(8)
  const denied: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/api/media/' + paid + '/') && !/preview\.(png|json)$/.test(r.url()))
      denied.push(r.url())
  })
  await page.goto('/?q=' + encodeURIComponent('Рассвет'))
  await page.evaluate(({ key, previous }) => localStorage.setItem(key, previous), { key, previous })
  const card = page.getByRole('button', { name: 'Рассвет в горах', exact: true })
  await card.click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('button', { name: /Попробовать приём бесплатно/ }).click()
  const cue = page.getByRole('region', { name: /Проба за инструментом/ })
  await expect(page.getByRole('img', { name: 'Страница 2 из 4' })).toBeVisible({ timeout: 15000 })
  await expect(cue).toContainText('0,75×')
  await cue.getByRole('button', { name: 'Попробовать упражнение' }).click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await expect(modal.getByLabel('Позиция')).toHaveAttribute('min', '62500')
  await expect(modal.getByLabel('Позиция')).toHaveAttribute('max', '71389')
  await page.goBack()
  await expect(modal.getByRole('button', { name: 'Купить ноты' })).toBeVisible()
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(previous)
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await expect(page.getByRole('searchbox')).toHaveValue('Рассвет')
  await expect(card).toBeVisible()
  expect(denied).toEqual([])
})

test('Если разбор стал платным, показываем сообщение и возвращаемся к выбранной пьесе', async ({ page }) => {
  await page.goto('/?score=' + demoId(2))
  await page.route('**/api/scores/' + demoId(108), async (r) => {
    const json = await (await r.fetch()).json()
    await r.fulfill({ json: { ...json, price: 30000, owned: false } })
  })
  await page.getByRole('button', { name: /Попробовать приём бесплатно/ }).click()
  await expect(page.getByRole('alert')).toContainText('Бесплатный разбор сейчас недоступен')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Ссылка на ноты' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Войти и проверить' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Вернуться к пьесе' }).click()
  await expect(page.getByRole('dialog', { name: 'Сады Киото' })).toBeVisible()
})

test('Диапазон упражнения и возврат после закрытия подсказки или смены сложности', async ({ page }) => {
  const paid = '/?keys=36-84&score=' + demoId(8)
  await page.goto(paid)
  const modal = page.getByRole('dialog')
  const start = modal.getByRole('button', { name: /Попробовать приём бесплатно/ })
  const back = modal.getByRole('button', { name: 'К пьесе «Рассвет в горах»' })
  const cue = modal.getByRole('region', { name: 'Проба за инструментом · такты 26–29' })
  await start.click()
  await expect(cue).toBeFocused()
  await expect(cue).toContainText('Для упражнения нужны F♯2–B4.')
  await expect(cue).toContainText('На клавиатуре C2–C6 этих клавиш хватает')
  await modal.getByRole('button', { name: 'Сравнить версии' }).click()
  const keys = modal.getByLabel('Диапазон клавиатуры')
  await keys.selectOption('custom')
  await modal.getByLabel('Нижняя нота').selectOption('45')
  await expect(cue).toContainText('Нужны басы до F♯2')
  await keys.selectOption('21-108')
  await expect(cue).not.toContainText('Для упражнения нужны')
  await modal.getByRole('button', { name: 'Закрыть упражнение', exact: true }).click()
  await expect(cue).toHaveCount(0)
  await expect(back).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(paid)
  await start.click()
  await expect(cue).toBeVisible()
  const beginner = modal.getByRole('button', { name: 'Начальный', exact: true })
  await beginner.click()
  await expect(beginner).toHaveAttribute('aria-pressed', 'true')
  await expect(cue).toHaveCount(0)
  await back.click()
  await expect(page).toHaveURL(paid)
  await expect(modal.getByRole('button', { name: 'Купить ноты' })).toBeEnabled()
})
