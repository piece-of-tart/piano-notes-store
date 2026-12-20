import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'

const index = (page: Page) => page.getByRole('region', { name: 'Где я это слышал?' })
const catalog = (url: URL) => url.pathname === '/api/scores' && url.searchParams.has('ids')

test('Кино · одна пьеса в двух фильмах, прослушивание без перезапуска и точная редакция', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  const music: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (/\/api\/media\/[^/]+\/(full|preview)\.json$/.test(path)) music.push(path)
  })
  await page.goto('/journal#films')
  const panel = index(page)
  await expect(panel).toBeInViewport()
  await expect(panel).toContainText('Фортепианная версия из каталога')
  await expect(panel.getByRole('link')).toHaveAttribute('href', /^https:\/\/www\.musicnotes\.com\//)
  expect(music).toEqual([])
  const track = '/api/media/' + demoId(15) + '/full.json'
  const response = page.waitForResponse('**' + track)
  await panel.getByRole('button', { name: 'Слушать — Лунный свет' }).click()
  expect((await response).ok()).toBe(true)
  await panel.getByRole('button', { name: 'Та же пьеса · «Судная ночь»' }).click()
  await expect(panel).toContainText('The Purge · 2013')
  await expect(panel.getByRole('link')).toHaveAttribute('href', /^https:\/\/www\.dreadcentral\.com\//)
  await expect(panel.getByRole('button', { name: 'Пауза — Лунный свет' })).toBeVisible()
  await panel.getByRole('button', { name: 'Открыть ноты — Лунный свет' }).click()
  await expect(page).toHaveURL(
    (url) => url.pathname === '/journal' && url.searchParams.get('score') === demoId(15),
  )
  await expect(page.getByRole('dialog')).toContainText('Клод Дебюсси')
  expect(music).toEqual([track])
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(panel).toContainText('The Purge · 2013')
})

test('Кино · поиск по двум названиям и году, выбор с клавиатуры и возврат из нот', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/journal')
  const panel = index(page)
  const search = panel.getByRole('searchbox', { name: 'Поиск фильма' })
  await search.fill('Фильма пока нет')
  await expect(panel.getByRole('status')).toContainText('В указателе пока нет такого фильма')
  await expect(panel.getByRole('button', { name: /Слушать/ })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Все фильмы' }).click()
  await expect(search).toBeFocused()
  if (isMobile) {
    await panel.getByRole('combobox').selectOption({ label: 'Судная ночь' })
  } else {
    await panel.getByRole('radio', { name: /Одиннадцать друзей/ }).press('ArrowDown')
    await expect(panel.getByRole('radio', { name: /Судная ночь/ })).toBeChecked()
  }
  await expect(panel).toContainText('The Purge · 2013')
  for (const [query, title] of [
    ["ocean's eleven", 'Лунный свет'],
    ['11 друзей', 'Лунный свет'],
    ['М', 'В пещере горного короля'],
    ['M', 'В пещере горного короля'],
    ['Django', 'К Элизе, WoO 59'],
    ['5 легких пьес', 'Прелюдия ми минор, соч. 28 № 4'],
    ['1973', 'Артист эстрады (The Entertainer)'],
    ['Lola', 'Прелюдия ре минор, BWV 851'],
  ]) {
    await search.fill(query)
    await expect(panel.getByRole('button', { name: 'Открыть ноты — ' + title, exact: true })).toBeVisible()
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await expect(panel.getByRole('link')).toHaveAttribute('href', /^https:\/\/www\.applis\.univ-tours\.fr\//)
  await panel.getByRole('button', { name: /Открыть ноты/ }).press('Enter')
  await expect(page).toHaveURL(new RegExp('/journal[?]score=' + demoId(56)))
  await page.goBack()
  await expect(search).toHaveValue('Lola')
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()
  await page.getByRole('button', { name: 'Практика', exact: true }).click()
  await expect(panel).toHaveCount(0)
  await page.getByRole('button', { name: 'Кино', exact: true }).click()
  await expect(panel).toBeVisible()
})

test('Кино · при недоступности издания остаются источник и текст, без подмены похожими нотами', async ({
  page,
}) => {
  let attempts = 0
  await page.route(catalog, async (route) => {
    if (++attempts === 1) return route.fulfill({ status: 503, json: { error: 'Ошибка' } })
    const response = await route.fetch()
    const { items } = await response.json()
    const score = items.find((s: { id: string }) => s.id === demoId(15))
    await route.fulfill({
      json: {
        items: [
          { ...score, id: demoId(16) },
          { ...score, composer: 'Другой автор' },
          { ...score, price: 25000 },
        ],
        total: 3,
      },
    })
  })
  await page.goto('/journal')
  const panel = index(page)
  await panel.getByRole('button', { name: 'Повторить' }).click()
  await expect(panel.getByRole('status')).toContainText('Это издание сейчас недоступно')
  await expect(panel.getByRole('link', { name: 'Musicnotes' })).toBeVisible()
  await expect(panel.getByRole('button', { name: /Слушать|Открыть ноты/ })).toHaveCount(0)
  expect(attempts).toBe(2)
})

test('Кино · в «Афере» можно сразу открыть нужный регтайм и вернуться ко всей программе', async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/journal#films')
  const panel = index(page)
  const search = panel.getByRole('searchbox')
  const titles = ['Артист эстрады (The Entertainer)', 'Утешение (Solace)', 'Pineapple Rag']
  await search.fill('Sting Pine Apple')
  await expect(panel).toContainText('The Sting · 1973')
  await expect(panel.getByRole('link', { name: 'Каталог AFI' })).toHaveAttribute(
    'href',
    'https://catalog.afi.com/Catalog/MovieDetails/54391',
  )
  await expect(panel.getByRole('button', { name: /Открыть ноты/ })).toHaveCount(1)
  await expect(panel.getByRole('button', { name: /Слушать подряд/ })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Открыть ноты — Pineapple Rag' }).press('Enter')
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(120))
  await expect(page.getByRole('dialog')).toContainText('Скотт Джоплин')
  await page.goBack()
  await expect(search).toHaveValue('Sting Pine Apple')
  await panel.getByRole('button', { name: 'Все пьесы из фильма' }).click()
  await expect(search).toHaveValue('')
  for (const title of titles) {
    await expect(panel.getByRole('button', { name: 'Открыть ноты — ' + title })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Слушать — ' + title })).toBeVisible()
  }
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Слушать подряд' }).click()
  await panel.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog', { name: 'Очередь прослушивания' })
  await expect(queue.getByRole('listitem').locator('b')).toHaveText(titles)
})

test('Кино · одно недоступное издание не попадает в очередь и не скрывает остальные', async ({ page }) => {
  await page.route(catalog, async (route) => {
    const response = await route.fetch()
    const { items } = await response.json()
    const scores = items.map((s: { id: string }) => (s.id === demoId(88) ? { ...s, owned: false } : s))
    await route.fulfill({ json: { items: scores.reverse(), total: scores.length } })
  })
  await page.goto('/journal#films')
  const panel = index(page)
  await panel.getByRole('searchbox').fill('Джоплин')
  await expect(panel.getByRole('status')).toContainText('Утешение (Solace)')
  await expect(panel.getByRole('button', { name: /Утешение/ })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Слушать подряд' }).click()
  await panel.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog', { name: 'Очередь прослушивания' })
  await expect(queue.getByRole('listitem').locator('b')).toHaveText([
    'Артист эстрады (The Entertainer)',
    'Pineapple Rag',
  ])
})
