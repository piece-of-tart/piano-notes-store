import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { instrument, peak } from './audio'

const params = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams)
const trigger = (page: Page) => page.getByRole('button', { name: 'Настроение', exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'По настроению' })
const listen = (page: Page) => dialog(page).getByRole('button', { name: /^Слушать —/ })
const open = (page: Page) => dialog(page).getByRole('button', { name: 'Открыть ноты' })
const sound = (page: Page) => expect.poll(() => peak(page), { timeout: 12000 }).toBeGreaterThan(0.001)
const silent = (page: Page) => expect.poll(() => peak(page)).toBe(0)

test('Настроение · шесть примеров по одному запросу, звук только по кнопке, фильтр на весь каталог', async ({
  page,
}) => {
  const paths: string[] = []
  await instrument(page)
  page.on('request', (r) => paths.push(new URL(r.url()).pathname + new URL(r.url()).search))
  const queries = () => paths.filter((path) => path.includes('moodExamples=true'))
  const media = () => paths.filter((path) => path.endsWith('.json') && path.startsWith('/api/media/'))
  await page.goto('/?page=2')
  await expect(page.getByRole('article').first()).toBeVisible()
  expect(queries()).toHaveLength(0)
  const sheet = dialog(page)
  await trigger(page).press('Enter')
  const grid = sheet.getByRole('group', { name: 'Настроение' })
  await expect(grid.getByRole('button')).toHaveCount(6)
  await expect(sheet).toContainText('Лунный свет')
  expect(queries()).toHaveLength(1)
  expect(media()).toHaveLength(0)
  for (const [name, number] of [
    ['Спокойствие', 15],
    ['Светлое', 22],
    ['Энергия', 25],
    ['Хоррор', 21],
  ] as const) {
    await grid.getByRole('button', { name: new RegExp(name) }).click()
    await silent(page)
    await listen(page).click()
    await sound(page)
    expect(media().at(-1)).toBe('/api/media/' + demoId(number) + '/full.json')
    await expect(page.locator('.player.floating')).toHaveCount(0)
  }
  expect(queries()).toHaveLength(1)
  expect(params(page)).toEqual({ page: '2' })
  await sheet.getByRole('button', { name: 'Показать 6 пьес' }).click()
  await expect(sheet).toHaveCount(0)
  await silent(page)
  await expect(page.getByRole('article')).toHaveCount(6)
  expect(params(page)).toEqual({ genre: 'horror' })
})

test('Минимализм · гостю доступно только превью, отключение звука и восстановление внутри окна', async ({
  page,
}) => {
  await instrument(page)
  const media: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/api/media/')) media.push(new URL(r.url()).pathname)
  })
  await page.goto('/?genre=minimalism')
  await trigger(page).click()
  const sheet = dialog(page)
  await expect(sheet).toContainText('Превью')
  await expect(sheet).toContainText('₽')
  await listen(page).click()
  await sound(page)
  await sheet.getByRole('button', { name: 'Выключить звук' }).click()
  await silent(page)
  await sheet.getByRole('button', { name: 'Включить звук' }).click()
  await sound(page)
  expect(media).toHaveLength(1)
  expect(media[0]).toMatch(/\/preview\.json$/)
  await open(page).click()
  await silent(page)
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(1)
  const id = media[0].split('/')[3]
  await expect.poll(() => params(page)).toEqual({ genre: 'minimalism', score: id })
  expect(media.every((path) => !path.includes('full.'))).toBe(true)
  await page.keyboard.press('Escape')
  await trigger(page).click()
  await sheet.getByRole('button', { name: 'Показать 5 пьес' }).click()
  await expect(page.getByRole('article')).toHaveCount(5)
  expect(params(page)).toEqual({ genre: 'minimalism', withGenre: 'calm' })
})

test('Настроение · быстрый поиск, одиночный менуэт и закрытие с клавиатуры не ломают звук', async ({
  page,
}) => {
  const searches: string[] = []
  await instrument(page)
  page.on('request', (r) => {
    const params = new URL(r.url()).searchParams
    if (params.get('moodExamples')) searches.push(params.get('q') || '')
  })
  await page.goto('/')
  const title = 'BWV Anh. 114'
  await expect(trigger(page)).toBeEnabled()
  await page.getByRole('searchbox').fill(title)
  await trigger(page).click()
  await expect(dialog(page)).toContainText('Менуэт')
  expect(searches).toEqual([title])
  await listen(page).press('Enter')
  await sound(page)
  await expect
    .poll(() =>
      dialog(page)
        .getByRole('progressbar')
        .evaluate((el) => (el as HTMLProgressElement).value),
    )
    .toBeGreaterThan(1050)
  await page.keyboard.press('Escape')
  await silent(page)
  await expect(trigger(page)).toBeFocused()
  await expect(page.getByRole('article')).toHaveCount(1)
  expect(params(page)).toEqual({ q: title })
})

test('Настроение · заменяет только настроение, точное издание совпадает с фильтрами и после обновления', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  const filters = {
    withGenre: 'classical',
    tonality: 'Bm',
    keys: '28-103',
    arranged: 'true',
    composer: 'grieg',
    maxPrice: '0',
    sort: 'asc',
    view: 'list',
  }
  await page.goto('/?' + new URLSearchParams({ genre: 'dramatic', ...filters }))
  await trigger(page).click()
  const sheet = dialog(page)
  await expect(sheet.getByRole('button', { name: /Драма/ })).toHaveAttribute('aria-pressed', 'true')
  await sheet.getByRole('button', { name: /Хоррор/ }).click()
  await expect(sheet).toContainText('Средний')
  await expect(sheet).toContainText('В пещере горного короля')
  expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await sheet.getByRole('button', { name: 'Показать 1 пьесу' }).click()
  await expect.poll(() => params(page)).toEqual({ ...filters, genre: 'horror' })
  await page.reload()
  await expect(page.getByRole('article')).toHaveCount(1)
  await trigger(page).click()
  await open(page).click()
  await expect.poll(() => params(page).score).toBe(demoId(103))
})

test('Настроение · два жанра требуют выбора, ошибка сервера допускает повтор, нет тихого сброса условий', async ({
  page,
}) => {
  let attempt = 0
  await page.route('**/api/scores?*moodExamples=true*', (route) => {
    attempt++
    return attempt === 1
      ? route.fulfill({ status: 503, json: { error: 'Временная ошибка' } })
      : route.continue()
  })
  await page.goto('/?genre=classical&withGenre=waltz')
  await trigger(page).click()
  const sheet = dialog(page)
  await expect(sheet).toContainText('Какой оставить?')
  expect(attempt).toBe(0)
  await sheet.getByRole('button', { name: 'Вальс' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Временная ошибка')
  await sheet.getByRole('button', { name: 'Повторить' }).click()
  await sheet.getByRole('button', { name: /Лирика/ }).click()
  await sheet.getByRole('button', { name: 'Показать 2 пьесы' }).click()
  expect(attempt).toBe(2)
  await expect(page.getByRole('article')).toHaveCount(2)
  expect(params(page)).toEqual({ genre: 'waltz', withGenre: 'lyrical' })
  await page.goto('/?q=НетТакойПьесы')
  await trigger(page).click()
  await expect(sheet).toContainText('нет пьес')
  await expect(listen(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(params(page)).toEqual({ q: 'НетТакойПьесы' })
})

test('Настроение · отмена не прерывает обычный плеер, закрытие останавливает отложенную загрузку', async ({
  page,
}) => {
  await instrument(page)
  await page.goto('/')
  await page
    .getByRole('article')
    .first()
    .getByRole('button', { name: /^Слушать —/ })
    .click()
  await sound(page)
  await trigger(page).click()
  await expect(listen(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('region', { name: 'MIDI-плеер' }).getByRole('button', { name: /^Пауза/ }),
  ).toBeVisible()
  await sound(page)
  let release!: () => void
  const gate = new Promise<void>((r) => {
    release = r
  })
  const url = '**/api/media/' + demoId(15) + '/full.json'
  await page.route(url, async (route) => {
    await gate
    await route.continue().catch(() => {})
  })
  await trigger(page).click()
  const request = page.waitForRequest(url)
  await listen(page).click()
  await request
  await expect(dialog(page)).toContainText('Загрузка…')
  await page.keyboard.press('Escape')
  release()
  await silent(page)
  await expect(page.locator('.player.floating')).toHaveCount(0)
  await trigger(page).click()
  await listen(page).click()
  await sound(page)
  await page.mouse.click(1, 1)
  await expect(dialog(page)).toHaveCount(0)
  await silent(page)
})
