import { expect, test } from '@playwright/test'
import { allowLateScoreResponse } from './score-requests'

test('Подборка · фильтры, ссылка на пьесу, возврат к выдаче и прямой вход', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto('/')
  await page.getByRole('link', { name: /После заката/ }).click()
  const pieces = page.getByRole('article')
  await expect(page.getByRole('heading', { name: 'После заката' })).toBeVisible()
  await expect(pieces.locator('h3')).toHaveText([
    'Лунная дорожка',
    'Тихая гавань',
    'Море в тумане',
    'Колыбельная',
  ])
  await page.getByLabel('Сложность', { exact: true }).selectOption('1')
  await expect(pieces).toHaveCount(2)
  await page.getByLabel('Список', { exact: true }).click()
  await page.getByRole('button', { name: 'Колыбельная', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('region', { name: 'Что разучим' })).toContainText('62 уд/мин')
  await expect(dialog).toContainText('3/4')
  const url = new URL(page.url())
  expect(url.searchParams.get('score')).toBeTruthy()
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  await dialog.getByRole('button', { name: 'Скопировать ссылку' }).click()
  const share = await dialog.getByLabel('Ссылка на пьесу').inputValue()
  expect(share).toEqual(url.origin + '/?score=' + url.searchParams.get('score'))
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await expect(pieces).toHaveCount(2)
  await expect(page.getByLabel('Список', { exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.goForward()
  await expect(dialog.getByRole('heading', { name: 'Колыбельная' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page).not.toHaveURL(/score=/)
  const receiver = await browser.newPage({ baseURL })
  try {
    const audio: string[] = []
    receiver.on('request', (req) => {
      if (/full\.json|preview\.json|\.mp3/.test(req.url())) audio.push(req.url())
    })
    await receiver.goto(share)
    await expect(receiver.getByRole('dialog')).toContainText('Колыбельная')
    await expect(receiver.getByText('Купить ноты')).toBeEnabled()
    expect(audio).toEqual([])
    await receiver.keyboard.press('Escape')
    await expect(receiver).toHaveURL(url.origin + '/')
    await receiver.goto('/?score=missing')
    await expect(receiver.getByRole('alert')).toContainText('Не удалось открыть пьесу')
    await expect(receiver.getByRole('article')).toHaveCount(12)
  } finally {
    await receiver.close()
  }
})

test('Очередь · автоматическая смена, навигация, избранное и открытие нот без перезапуска', async ({
  page,
}) => {
  await page.goto('/?collection=waltz')
  await expect(page.getByRole('article')).toHaveCount(2)
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  const p = page.getByRole('region', { name: 'MIDI-плеер' })
  const position = p.getByLabel('Позиция')
  await expect(p).toContainText('Осенний вальс')
  await expect(p.getByLabel('Предыдущая пьеса')).toBeDisabled()
  await expect.poll(async () => Number(await position.inputValue())).toBeGreaterThan(0)
  await p.getByRole('button', { name: /Пауза/ }).click()
  await position.press('End')
  await expect(position).toHaveValue((await position.getAttribute('max'))!)
  await p.getByLabel('Слушать — Осенний вальс').click()
  await expect.poll(async () => Number(await position.inputValue())).toBeLessThan(4000)
  await expect(p.getByLabel('Пауза — Осенний вальс')).toBeVisible()
  await position.press('End')
  await expect(p).toContainText('Вечерний Париж')
  await expect(p.getByLabel('Следующая пьеса')).toBeDisabled()
  await p.getByLabel('Предыдущая пьеса').click()
  await expect(p).toContainText('Осенний вальс')
  await p.getByLabel('Следующая пьеса').click()
  await p.getByLabel('Очередь прослушивания').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('listitem')).toHaveCount(2)
  await dialog.getByRole('button', { name: 'Выбрать — Осенний вальс' }).click()
  await expect(dialog).toHaveCount(0)
  await p.getByLabel('В избранное в плеере').click()
  await expect(p.getByLabel('Убрать из избранного в плеере')).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Цена', { exact: true }).selectOption('20000')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await expect.poll(async () => Number(await position.inputValue())).toBeGreaterThan(100)
  const before = Number(await position.inputValue())
  await p.getByLabel('Открыть ноты — Осенний вальс').click()
  await expect(dialog.getByRole('button', { name: /Пауза/ })).toBeVisible()
  expect(Number(await dialog.getByLabel('Позиция').inputValue())).toBeGreaterThanOrEqual(before)
  await expect(dialog.getByText('Купить ноты')).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(p).toHaveCount(0)
  await page.getByRole('navigation').getByText('Избранное').click()
  await expect(page.getByRole('article')).toContainText('Осенний вальс')
})

test('Прямая ссылка · поздний ответ не прерывает следующую пьесу', async ({ page }) => {
  const id = '10000000-0000-4000-8000-000000000001'
  await allowLateScoreResponse(page, id)
  const path = '/api/scores/' + id
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**' + path, async (route) => {
    await wait
    await route.continue()
  })
  const requested = page.waitForRequest('**' + path)
  const response = page.waitForResponse('**' + path)
  await page.goto('/?score=' + id)
  await requested
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Слушать — Сады Киото' }).click()
  const p = page.getByRole('region', { name: 'MIDI-плеер' })
  await expect(p).toContainText('Сады Киото')
  release()
  await (await response).finished()
  await expect.poll(async () => Number(await p.getByLabel('Позиция').inputValue())).toBeGreaterThan(200)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).not.toHaveURL(/score=/)
})
