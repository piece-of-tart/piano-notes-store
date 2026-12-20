import { expect, test, type Page } from '@playwright/test'

const params = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams)
const search = (page: Page) => page.getByRole('searchbox', { name: 'Поиск нот' })
const suggestion = (page: Page) => page.getByRole('button', { name: /^Искать (?:как |по фильтрам )/ })

test('Поиск жанра · текст остаётся до выбора подсказки, включая запрос с результатами', async ({ page }) => {
  await page.goto('/?q=Вальс')
  await expect(page.getByRole('article')).toHaveCount(3)
  const button = suggestion(page)
  await expect(button).toHaveAccessibleName('Искать как жанр «Вальс»')
  await expect(search(page)).toHaveValue('Вальс')
  expect(params(page)).toEqual({ q: 'Вальс' })
  await search(page).fill('Осенний вальс')
  await expect(button).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(1)
  await search(page).fill('Вальс')
  await button.press('Enter')
  await expect(page.getByLabel('Жанр', { exact: true })).toBeFocused()
  await expect(search(page)).toHaveValue('')
  await expect(page.getByRole('article')).toHaveCount(5)
  expect(params(page)).toEqual({ genre: 'waltz' })
})

test('Поиск настроения · дополняет жанр и оставляет выбранную версию и ограничения', async ({ page }) => {
  const filters = {
    genre: 'dramatic',
    keys: '36-96',
    level: '1',
    maxPrice: '0',
    maxDuration: '900',
    arranged: 'true',
    sort: 'new',
    view: 'list',
  }
  await page.goto('/?' + new URLSearchParams({ ...filters, q: 'Хоррор' }))
  await expect(page.getByRole('heading', { name: 'Ничего не найдено' })).toBeVisible()
  await page.getByRole('button', { name: 'Искать как настроение «Хоррор»' }).click()
  const card = page.getByRole('article')
  await expect(card).toContainText('В пещере горного короля')
  await expect(card).toContainText('Фрагмент')
  expect(params(page)).toEqual({ ...filters, withGenre: 'horror' })
  await page.reload()
  await expect(card).toContainText('В пещере горного короля')
  await expect(suggestion(page)).toHaveCount(0)
})

test('Поиск жанра · третий тег не добавляется, длинная подсказка помещается на телефоне', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/?genre=classical&withGenre=lyrical&q=Сонатины')
  await expect(search(page)).toHaveValue('Сонатины')
  await expect(suggestion(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Убрать фильтр — Лирика' }).click()
  const button = suggestion(page)
  await expect(button).toHaveAccessibleName('Искать как жанр «Сонаты и сонатины»')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await button.click()
  const pair = { genre: 'classical', withGenre: 'sonata' }
  await expect.poll(() => params(page)).toEqual(pair)
  await search(page).fill('Классика')
  await button.click()
  await expect.poll(() => params(page)).toEqual(pair)
  await expect(search(page)).toHaveValue('')
})

test('Лирический вальс · оба фильтра работают только после подтверждения и сохраняют условия', async ({
  page,
}) => {
  const filters = { level: '2', maxPrice: '0', keys: '21-108', complete: 'true', sort: 'asc', view: 'list' }
  const q = 'лирический вальс'
  await page.goto('/?' + new URLSearchParams({ ...filters, q }))
  const button = suggestion(page)
  await expect(button).toHaveAccessibleName('Искать по фильтрам «Вальс» + «Лирика»')
  await expect(search(page)).toHaveValue(q)
  expect(params(page)).toEqual({ ...filters, q })
  await button.press('Enter')
  await expect(search(page)).toHaveValue('')
  await expect(page.getByLabel('Жанр', { exact: true })).toBeFocused()
  await expect.poll(() => params(page)).toEqual({ ...filters, genre: 'waltz', withGenre: 'lyrical' })
  const card = page.getByRole('article')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('Вальс си минор, соч. 69 № 2')
  await page.reload()
  await expect(card).toContainText('Фридерик Шопен')
  await expect(suggestion(page)).toHaveCount(0)
})

test('Фраза с настроением · первый тег остаётся на месте, конфликт или название не вытесняют выбор', async ({
  page,
}) => {
  await page.goto('/?genre=calm&q=Minimalism%20Calm')
  const button = suggestion(page)
  await expect(button).toHaveAccessibleName('Искать по фильтрам «Минимализм» + «Спокойствие»')
  await button.click()
  await expect(page.getByRole('article')).toHaveCount(5)
  const pair = { genre: 'calm', withGenre: 'minimalism' }
  await expect.poll(() => params(page)).toEqual(pair)
  for (const q of ['Тревожная прелюдия', 'Спокойный минимализм Баха']) {
    await search(page).fill(q)
    await expect.poll(() => params(page)).toEqual({ ...pair, q })
    await expect(button).toHaveCount(0)
  }
  await search(page).fill('спокойный минимализм')
  await button.click()
  await expect.poll(() => params(page)).toEqual(pair)
})

test('Поиск на узком экране · длинная пара не обрезается, для пустой пары есть другие настроения', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/?q=' + encodeURIComponent('драматические сонаты и сонатины'))
  const button = suggestion(page)
  await expect(button).toHaveAccessibleName('Искать по фильтрам «Сонаты и сонатины» + «Драма»')
  expect(
    await button.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
  ).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await search(page).fill('Хоррор + минимализм')
  await expect(button).toHaveAccessibleName('Искать по фильтрам «Минимализм» + «Хоррор»')
  await button.click()
  await expect.poll(() => params(page)).toEqual({ genre: 'minimalism', withGenre: 'horror' })
  await expect(page.getByRole('heading', { name: 'Ничего не найдено' })).toBeVisible()
  await page
    .getByRole('group', { name: 'Добавить жанр или настроение' })
    .getByRole('button', { name: 'Лирика 3' })
    .click()
  await expect(page.getByRole('article')).toHaveCount(3)
})
