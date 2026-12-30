import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import classics from '../../internal/media/classical/catalog.json' with { type: 'json' }
import composers from '../../internal/market/composers.json' with { type: 'json' }

const about = (page: Page) => page.getByRole('region', { name: 'Об авторе' })
const directory = (page: Page) => page.getByRole('region', { name: 'Композиторы' })
const workCount = (name: string) => classics.filter((s) => s.composer.split(' и ').includes(name)).length
const beethovenWorks = workCount('Людвиг ван Бетховен')

test('Композиторы · из галереи в справочник, этюды на одной странице и возврат к поиску', async ({
  page,
}) => {
  await page.goto('/')
  const authors = directory(page)
  await expect(page.getByRole('article')).toHaveCount(12)
  await authors.scrollIntoViewIfNeeded()
  await expect(authors.getByRole('link', { name: /Бетховен/ })).toContainText(beethovenWorks + ' пьес')
  const all = authors.getByRole('link', { name: 'Все авторы' })
  await all.press('Enter')
  await expect(page).toHaveURL(/\/composers$/)
  await expect(authors.getByRole('heading')).toHaveText('Композиторы ' + composers.length)
  await expect(authors.getByRole('link', { name: /пьес/ })).toHaveCount(composers.length)
  const search = authors.getByRole('searchbox', { name: 'Найти композитора' })
  await search.fill('Гаидн')
  await expect(authors.getByText('По этому имени нет страниц авторов.')).toBeVisible()
  for (const [query, name] of [
    ['Händel', 'Георг Фридрих Гендель'],
    ['Haendel', 'Георг Фридрих Гендель'],
    ['George Frideric Handel', 'Георг Фридрих Гендель'],
    ['Christian Pezold', 'Кристиан Петцольд'],
    ['Пецольд', 'Кристиан Петцольд'],
    ['Carl Czerny', 'Карл Черни'],
    ['Karl Czerny', 'Карл Черни'],
    ['Domenico Scarlatti', 'Доменико Скарлатти'],
    ['Muzio Clementi', 'Муцио Клементи'],
    ['Johannes Brahms', 'Иоганнес Брамс'],
    ['Пётр Чайковский'.normalize('NFD'), 'Пётр Чайковский'],
    ['Петр', 'Пётр Чайковский'],
    ['Йозеф Гайдн', 'Йозеф Гайдн'],
    ['burgmuller', 'Фридрих Бургмюллер'],
  ]) {
    await search.fill(query)
    await expect(authors.getByRole('link', { name })).toBeVisible()
  }
  await search.fill('Burgmüller')
  const link = authors.getByRole('link', { name: /Фридрих Бургмюллер/ })
  const etudes = workCount('Фридрих Бургмюллер')
  await expect(link).toContainText(etudes + ' пьес')
  await link.press('Enter')
  await expect(page).toHaveURL(/composer=burgmuller/)
  await expect(page.getByRole('article')).toHaveCount(etudes)
  await expect(page.getByRole('button', { name: 'Далее', exact: true })).toHaveCount(0)
  const cycle = page.getByRole('link', { name: 'Лёгкие этюды' })
  await cycle.press('Enter')
  await expect(page).toHaveURL(/collection=burgmuller-etudes/)
  await page.goBack()
  await expect(about(page)).toContainText('Фридрих Бургмюллер')
  await expect(cycle).toBeFocused()
  await page.goBack()
  await expect(search).toHaveValue('Burgmüller')
  await expect(authors.getByRole('heading', { name: 'Композиторы 1', exact: true })).toBeVisible()
  await expect(link).toBeFocused()
  await authors.getByRole('button', { name: 'Очистить имя' }).press('Enter')
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()
  await expect(page).toHaveURL(/\/composers$/)
  await page.goBack()
  await expect(all).toBeFocused()
})

test('Указатель · два Баха по фамилии, отдельные страницы по полному имени и инициалам', async ({ page }) => {
  await page.goto('/composers?q=Bach')
  const authors = directory(page)
  const search = authors.getByRole('searchbox', { name: 'Найти композитора' })
  const js = authors.getByRole('link', { name: /Иоганн Себастьян Бах/ })
  const cpe = authors.getByRole('link', { name: /Карл Филипп Эмануэль Бах/ })
  for (const surname of ['Bach', 'Бах']) {
    await search.fill(surname)
    await expect(authors.getByRole('heading')).toHaveText('Композиторы 2')
    await expect(js).toHaveAttribute('href', '/?composer=bach')
    await expect(cpe).toHaveAttribute('href', '/?composer=cpe-bach')
  }
  for (const [query, author] of [
    ['Johann Sebastian Bach', js],
    ['И. С. Бах', js],
    ['JS Bach', js],
    ['Carl Philipp Emanuel Bach', cpe],
    ['К. Ф. Э. Бах', cpe],
    ['C. P. E. Bach', cpe],
  ] as const) {
    await search.fill(query)
    await expect(authors.getByRole('heading')).toHaveText('Композиторы 1')
    await expect(author).toBeVisible()
  }
  await cpe.press('Enter')
  await expect(page).toHaveURL('/?composer=cpe-bach')
  await expect(about(page).getByRole('heading')).toHaveText('Карл Филипп Эмануэль Бах')
  await expect(page.getByRole('article')).toHaveCount(workCount('Карл Филипп Эмануэль Бах'))
  await about(page).getByRole('button', { name: 'Открыть ноты — Рондо ми-бемоль мажор, H. 288' }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(233))
})

test('Указатель · тетрадь ведёт к сборнику, без вымышленного композитора', async ({ page }) => {
  await page.goto('/composers?q=Bach')
  const authors = directory(page)
  const search = authors.getByRole('searchbox', { name: 'Найти композитора' })
  const notebook = authors.getByRole('link', { name: /Из тетради Анны Магдалены Бах/ })
  await expect(authors.getByRole('link', { name: /Иоганн Себастьян Бах/ })).toBeVisible()
  await expect(notebook).toHaveCount(0)
  for (const query of ['Аноним', 'Неизвестный автор', 'Anonymous', 'Anna Magdalena Bach', 'Анна Магдалена']) {
    await search.fill(query)
    await expect(notebook).toContainText('Сборник · 10 пьес')
  }
  await expect(authors.getByRole('heading', { name: 'Композиторы 0' })).toBeVisible()
  await expect(notebook).toContainText('Авторство этих пьес не установлено.')
  await notebook.press('Enter')
  await expect(page).toHaveURL('/?collection=anna-magdalena')
  await expect(page.getByRole('article')).toHaveCount(10)
  await page.goBack()
  await expect(search).toHaveValue('Анна Магдалена')
  await expect(notebook).toBeFocused()

  await page.route(
    (url) => url.pathname === '/api/scores' && !!url.searchParams.get('ids')?.includes(demoId(126)),
    async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      data.items = data.items.filter((s: { id: string }) => s.id !== demoId(126))
      await route.fulfill({ response, json: data })
    },
  )
  await page.reload()
  await expect(authors.getByText('По этому имени нет страниц авторов.')).toBeVisible()
  await expect(notebook).toHaveCount(0)
})

test('Композиторы · возврат к портрету на полке и смена фокуса до её загрузки', async ({ page }) => {
  await page.goto('/')
  const cards = page.getByRole('article')
  const shelf = directory(page)
  const tile = shelf.getByRole('link', { name: /Бетховен/ })
  const search = page.getByRole('searchbox', { name: 'Поиск нот' })
  await expect(cards).toHaveCount(12)
  await shelf.scrollIntoViewIfNeeded()
  for (const moveFocus of [false, true]) {
    await tile.press('Enter')
    await expect(about(page).getByRole('heading')).toHaveText('Людвиг ван Бетховен')
    // Let the catalog restore its scroll before the portraits become available.
    let delayed = false
    await page.route(
      (url) =>
        url.pathname === '/api/scores' && !!url.searchParams.get('ids')?.split(',').includes(demoId(101)),
      async (route) => {
        await expect(cards).toHaveCount(12)
        if (moveFocus) await search.focus()
        delayed = true
        await route.continue()
      },
      { times: 1 },
    )
    await page.goBack()
    await expect(tile).toBeVisible()
    expect(delayed).toBe(true)
    await expect(moveFocus ? search : tile).toBeFocused()
  }
})

test('Композиторы · из списка к Бетховену, учебная версия и возврат к позиции и фильтрам', async ({
  page,
}) => {
  await page.goto('/?q=Beethoven&maxPrice=0&view=list')
  const cards = page.getByRole('article')
  const firstPage = Math.min(12, beethovenWorks)
  await expect(cards).toHaveCount(firstPage)
  await expect(page.locator('.storefront-head .count')).toHaveText(String(beethovenWorks))
  const link = cards.nth(7).getByRole('link', { name: 'Людвиг ван Бетховен' })
  await page.evaluate(() => document.fonts.ready)
  await link.focus()
  await link.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const before = await page.evaluate(() => scrollY)
  expect(before).toBeGreaterThan(100)
  await link.press('Enter')
  await expect(page).toHaveURL(/composer=beethoven/)
  await expect(about(page).getByRole('heading')).toHaveText('Людвиг ван Бетховен')
  await expect(cards).toHaveCount(beethovenWorks)
  await expect(page.getByRole('button', { name: 'Далее', exact: true })).toHaveCount(0)
  for (const [name, key] of [
    ['Соната № 6, соч. 10 № 2', 'beethoven-op-10-2'],
    ['Соната № 24, соч. 78', 'beethoven-op-78'],
    ['Соната № 25, соч. 79', 'beethoven-op-79'],
    ['Соната № 27, соч. 90', 'beethoven-op-90'],
  ]) {
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('href', '/?collection=' + key)
  }
  await expect(page.getByRole('link', { name: 'Патетическая соната' })).toHaveAttribute(
    'href',
    '/?collection=pathetique',
  )
  await expect(page.getByRole('link', { name: 'Финалы сонат' })).toHaveAttribute(
    'href',
    '/?collection=sonata-finales',
  )
  await page.getByLabel('Сложность', { exact: true }).selectOption('1')
  await expect(cards).toHaveCount(1)
  await expect(about(page).getByText('С чего начать')).toHaveCount(0)
  await cards.getByRole('button', { name: 'К Элизе, WoO 59', exact: true }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(101))
  await expect(page.getByRole('dialog')).toContainText('Учебный фрагмент')
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('Сложность', { exact: true })).toHaveValue('1')
  await page.goBack()
  await expect(cards).toHaveCount(firstPage)
  await expect(link).toBeFocused()
  await expect(page.getByRole('searchbox')).toHaveValue('Beethoven')
  await expect(page.getByLabel('Цена', { exact: true })).toHaveValue('0')
  await expect(page.getByRole('button', { name: 'Список', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect.poll(() => page.evaluate((y) => Math.abs(scrollY - y), before)).toBeLessThan(12)
})

test('Композиторы · два автора одного регтайма и анонимные пьесы из тетради', async ({ page }) => {
  await page.goto('/?q=Sun+Flower+Slow+Drag')
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(1)
  await expect(cards.getByRole('link', { name: 'Скотт Джоплин' })).toHaveAttribute(
    'href',
    '/?composer=joplin',
  )
  await expect(cards.getByRole('link', { name: 'Скотт Хейден' })).toHaveAttribute('href', '/?composer=hayden')
  await cards.getByRole('button', { name: 'Sun Flower Slow Drag', exact: true }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(117))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('link', { name: 'Скотт Джоплин' })).toBeVisible()
  await dialog.getByRole('link', { name: 'Скотт Хейден' }).click()
  await expect(about(page).getByRole('heading')).toHaveText('Скотт Хейден')
  await expect(cards).toHaveCount(workCount('Скотт Хейден'))
  await cards.getByRole('link', { name: 'Скотт Джоплин' }).click()
  await expect(cards).toHaveCount(workCount('Скотт Джоплин'))
  await expect(cards.filter({ hasText: 'Pineapple Rag' })).toHaveCount(1)
  await expect(cards.filter({ hasText: 'Sun Flower Slow Drag' })).toHaveCount(1)
  await page.getByRole('link', { name: /Как звучит мир настройщика/ }).click()
  await expect(page).toHaveURL(/\/journal\/tuner$/)

  await page.goto('/?collection=anna-magdalena')
  await expect(cards.filter({ hasText: 'Неизвестный автор' })).toHaveCount(10)
  await expect(cards.getByRole('link')).toHaveCount(0)
})

test('Начало занятия · от первых восьми тактов Черни к циклу мелодических этюдов', async ({ page }) => {
  const batches: string[][] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    const ids = url.searchParams.get('ids')
    if (url.pathname === '/api/scores' && ids) batches.push(ids.split(','))
  })
  await page.goto('/composers?q=Czerny')
  const link = directory(page).getByRole('link', { name: /Карл Черни/ })
  const count = workCount('Карл Черни')
  await expect(link).toContainText(count + ' пьес')
  expect(batches.some((batch) => batch.includes(demoId(127)))).toBe(true)
  expect(batches.every((batch) => batch.length <= 100 && batch.length === new Set(batch).size)).toBe(true)
  await link.press('Enter')
  await expect(page).toHaveURL('/?composer=czerny')
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(count)
  const covers = await cards.locator('.cover > .art').evaluateAll((tiles) =>
    tiles.map((tile) => {
      const style = getComputedStyle(tile.firstElementChild ?? tile)
      return style.backgroundImage + style.backgroundPosition
    }),
  )
  expect(new Set(covers).size).toBe(count)
  expect(covers.some((cover) => cover.includes('/covers.webp'))).toBe(true)
  await expect(page.getByRole('link', { name: 'Восьмитактовые упражнения' })).toHaveAttribute(
    'href',
    '/?collection=czerny-821',
  )
  await about(page)
    .getByRole('button', { name: /Открыть ноты.*821/ })
    .click()
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(127))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('link', { name: /Мелодические этюды/ })).toHaveCount(0)
  await expect(dialog.getByRole('link', { name: /Восьмитактовые упражнения/ })).toHaveAttribute(
    'href',
    '/?collection=czerny-821',
  )
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('link', { name: 'Мелодические этюды' }).press('Enter')
  await expect(page).toHaveURL('/?collection=czerny-etudes')
  await expect(cards.locator('h3')).toHaveText(
    Array.from({ length: 10 }, (_, i) => 'Мелодический этюд № ' + (i + 1) + ', соч. 840'),
  )
})

test('Композиторы · с чего начать у Марии Ланской, гостю доступно только превью', async ({ page }) => {
  const tracks: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (/^\/api\/media\/[^/]+\/(full|preview)\.json$/.test(path)) tracks.push(path)
  })
  await page.goto('/?composer=lanskaya')
  const hero = about(page)
  await expect(page.getByRole('article')).toHaveCount(3)
  await expect(hero).toContainText('вымышленное имя')
  await expect(hero).toContainText('С чего начать')
  const choice = hero.getByRole('button', { name: 'Открыть ноты — Сады Киото' })
  await expect(choice).toContainText('Превью')
  expect(tracks).toEqual([])
  const preview = page.waitForResponse('**/api/media/' + demoId(2) + '/preview.json')
  await hero.getByRole('button', { name: 'Слушать — Сады Киото' }).click()
  expect((await preview).ok()).toBe(true)
  await choice.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Пауза — Сады Киото' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Купить ноты' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Скачать PDF' })).toHaveCount(0)
  expect(tracks).toEqual(['/api/media/' + demoId(2) + '/preview.json'])
})
