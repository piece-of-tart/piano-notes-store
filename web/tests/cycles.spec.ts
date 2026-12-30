import { test, expect } from '@playwright/test'
import { demoId } from '../src/collections'
import { cycles } from '../src/cycles'
import classics from '../../internal/media/classical/catalog.json' with { type: 'json' }
import { instrument, peak } from './audio'

test('BWV 849 · прелюдия всегда звучит первой, поиск можно уточнить до фуги', async ({ page }) => {
  const query = page.getByRole('searchbox')
  const results = page.getByRole('article')
  const prelude = 'Прелюдия до-диез минор, BWV 849'
  const fugue = 'Фуга до-диез минор, BWV 849'
  await page.goto('/?q=BWV849')
  await expect(results).toHaveCount(2)
  const listen = page.getByRole('button', { name: 'Слушать обе части' })
  const start = page.waitForResponse('**/api/media/' + demoId(86) + '/full.json')
  await listen.click()
  expect((await start).ok()).toBe(true)
  const player = page.getByRole('region', { name: 'MIDI-плеер' })
  await expect(player).toContainText(prelude)
  await player.getByLabel('Следующая пьеса').click()
  await expect(player).toContainText(fugue)
  await query.fill('Фуга BWV 849')
  await expect(results).toHaveCount(1)
  await expect(listen).toHaveCount(0)
  await expect(results).toContainText(fugue)
  await page.getByRole('link', { name: /Прелюдия и фуга до-диез минор/ }).click()
  await expect(page).toHaveURL(/collection=bwv-849/)
  await expect(results.locator('h3')).toHaveText([prelude, fugue])
  await page.goBack()
  await expect(query).toHaveValue('Фуга BWV 849')
  await expect(results).toHaveCount(1)
})

test('BWV 853 · две тональности одной пары и обе части в очереди', async ({ page }) => {
  const prelude = 'Прелюдия ми-бемоль минор, BWV 853'
  const fugue = 'Фуга ре-диез минор, BWV 853'
  const listen = page.getByRole('button', { name: 'Слушать обе части' })
  for (const [tonality, title] of [
    ['Ebm', prelude],
    ['D#m', fugue],
  ]) {
    await page.goto('/?' + new URLSearchParams({ q: 'BWV853', tonality }))
    await expect(page.getByRole('article').locator('h3')).toHaveText([title])
    await expect(listen).toHaveCount(0)
  }
  await page.goto('/?q=BWV853')
  await expect(page.getByRole('link', { name: /Избранное из ХТК I/ })).toHaveAttribute(
    'href',
    '/?collection=wtc',
  )
  await listen.click()
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog', { name: 'Очередь прослушивания' })
  await expect(queue.getByRole('heading', { name: 'Прелюдия и фуга, BWV 853' })).toBeVisible()
  await expect(queue.getByRole('listitem').locator('b')).toHaveText([prelude, fugue])
})

test('ХТК I · 11 прелюдий и 8 фуг в порядке BWV в сборнике и очереди', async ({ page }) => {
  const bwv = [847, 848, 849, 850, 851, 853, 854, 855, 856, 861, 862]
  const titles = bwv.flatMap((n) => {
    const prelude = new RegExp('^Прелюдия .* BWV ' + n + '$')
    return [847, 850, 854].includes(n) ? [prelude] : [prelude, new RegExp('^Фуга .* BWV ' + n + '$')]
  })
  await page.goto('/?collection=wtc')
  const cards = page.getByRole('article')
  await expect(cards.locator('h3')).toHaveText(titles)
  await expect(cards.getByText('Бесплатно', { exact: true })).toHaveCount(titles.length)
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog', { name: 'Очередь прослушивания' })
  await expect(queue.getByRole('listitem').locator('b')).toHaveText(titles)
})

test('Сборники · очередь охватывает все 18 этюдов и учитывает порядок в сборнике', async ({ page }) => {
  await page.goto('/')
  const section = page.getByRole('region', { name: 'Циклы и сборники' })
  const links = section.getByRole('link')
  await expect(links).toHaveCount(4)
  await section.getByRole('button', { name: /Все сборники/ }).click()
  await expect(links).toHaveCount(cycles.length)
  await section.getByRole('link', { name: /Лёгкие этюды/ }).click()
  await expect(page).toHaveURL(/collection=burgmuller-etudes/)
  const results = page.getByRole('article')
  await expect(results).toHaveCount(18)
  await expect(results.first()).toContainText('Искренность')
  await expect(results.last()).toContainText('Беспокойство')
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog').getByRole('listitem')
  await expect(queue).toHaveCount(18)
  await expect(queue.nth(1)).toContainText('Арабеска')
  await expect(queue.last()).toContainText('Беспокойство')
})

test('Бах · от тетради Вильгельма Фридемана к пяти пьесам из семейных тетрадей', async ({ page }) => {
  await page.goto('/?q=' + encodeURIComponent('Вильгельма Фридемана'))
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(3)
  for (const bwv of [994, 926, 928]) await expect(cards.filter({ hasText: 'BWV ' + bwv })).toHaveCount(1)
  await page.getByRole('link', { name: /Из семейных тетрадей Баха/ }).click()
  await expect(page).toHaveURL('/?collection=bach-notebooks')
  await expect(cards.locator('h3')).toHaveText([/BWV 994$/, /BWV 926$/, /BWV 928$/, /BWV 512$/, /BWV 691$/])
  await expect(cards.getByText('Бесплатно', { exact: true })).toHaveCount(5)
})

test('Бах · 11 инвенций, в начале второй инвенции звучит только правая рука', async ({ page }) => {
  await instrument(page)
  await page.goto('/?maxPrice=0')
  const shelf = page.getByRole('region', { name: 'Новое в классике' })
  await shelf.getByRole('button', { name: /Все сборники/ }).click()
  await shelf.getByRole('link', { name: /Двухголосные инвенции/ }).click()
  await expect(page).toHaveURL('/?collection=bach-inventions')
  const cards = page.getByRole('article')
  await expect(cards.getByText('Бесплатно', { exact: true })).toHaveCount(11)
  await expect(cards.last()).toContainText('Инвенция № 15 си минор')
  await cards
    .first()
    .getByRole('button', { name: /^Инвенция № 2 до минор/ })
    .click()
  const dialog = page.getByRole('dialog')
  const hands = dialog.getByRole('group', { name: 'Какую партию слушать' })
  await hands.getByRole('button', { name: 'Левая' }).click()
  await dialog.getByRole('button', { name: /Слушать/ }).click()
  await expect(dialog.getByText('Пауза левой руки')).toBeVisible()
  await hands.getByRole('button', { name: 'Правая' }).click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
})

test('Гендель · Эйлсфордские пьесы по порядку и раздельное прослушивание партий', async ({ page }) => {
  await instrument(page)
  await page.goto('/?maxPrice=0')
  const shelf = page.getByRole('region', { name: 'Новое в классике' })
  await shelf.getByRole('button', { name: /Все сборники/ }).click()
  await shelf.getByRole('link', { name: /Эйлсфордские пьесы/ }).click()
  await expect(page).toHaveURL('/?collection=aylesford')
  const cards = page.getByRole('article')
  await expect(cards.getByText('Бесплатно', { exact: true })).toHaveCount(20)
  await expect(cards.first()).toContainText('Увертюра соль минор')
  await expect(cards.nth(18)).toContainText('Менуэт ля минор (Трио)')
  await expect(cards.last()).toContainText('Сонатина ля минор, HWV 584')
  await cards.last().getByRole('heading').getByRole('button').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Источник нот · Mutopia № 169')).toBeVisible()
  const hands = dialog.getByRole('group', { name: 'Какую партию слушать' })
  await hands.getByRole('button', { name: 'Левая' }).click()
  await dialog.getByRole('button', { name: /Слушать/ }).click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  const right = hands.getByRole('button', { name: 'Правая' })
  await right.click()
  await expect(right).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
})

test('Черни · 19 бесплатных упражнений соч. 821 по порядку в каталоге и очереди', async ({ page }) => {
  await page.goto('/?maxPrice=0')
  const shelf = page.getByRole('region', { name: 'Новое в классике' })
  await shelf.getByRole('button', { name: /Все сборники/ }).click()
  await shelf.getByRole('link', { name: /Восьмитактовые упражнения/ }).click()
  await expect(page).toHaveURL('/?collection=czerny-821')
  const cards = page.getByRole('article')
  const titles = Array.from({ length: 19 }, (_, i) => 'Восьмитактовое упражнение № ' + (i + 1) + ', соч. 821')
  await expect(cards.locator('h3')).toHaveText(titles)
  await expect(cards.getByText('Бесплатно', { exact: true })).toHaveCount(titles.length)
  await expect(cards.getByText('1 стр.', { exact: true })).toHaveCount(titles.length)
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog').getByRole('listitem')
  await expect(queue).toHaveCount(titles.length)
  await expect(queue).toContainText(titles)
})

test('Черни · повторы и партии рук в упражнении № 14 с размером 3/8', async ({ page }) => {
  await page.goto('/?score=' + demoId(143))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Источник нот · Mutopia № 2079')).toBeVisible()
  await expect(dialog.getByText('3/8', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: /Включить повтор — такты 9–12/ }).click()
  const position = dialog.getByLabel('Позиция', { exact: true })
  await expect(position).toHaveAttribute('min', '6545')
  await expect(position).toHaveAttribute('max', '9818')
  const hand = dialog.getByRole('group', { name: 'Какую партию слушать' })
  const left = hand.getByRole('button', { name: 'Левая', exact: true })
  await left.click()
  await expect(left).toHaveAttribute('aria-pressed', 'true')
})

test('Из нот · переход к сюите сохраняет точную аранжировку в истории', async ({ page }) => {
  await page.goto('/?score=' + demoId(103))
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('link', { name: /Пер Гюнт/ }).click()
  await expect(page).toHaveURL(/collection=peer-gynt/)
  await expect(page.getByRole('article')).toHaveCount(2)
  await page.goBack()
  await expect(dialog.getByRole('button', { name: 'Средний', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('Первые менуэты · все три пьесы подходят для 49 клавиш и занимают по странице', async ({ page }) => {
  await page.goto('/?collection=first-minuets&keys=36-84')
  await expect(page.getByRole('heading', { name: 'Первые менуэты' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Убрать фильтр — 49 клавиш/ })).toBeVisible()
  const cards = page.getByRole('article')
  await expect(cards.locator('h3')).toHaveText([
    'Менуэт фа мажор, KV 2',
    'Менуэт соль мажор, BWV Anh. 114',
    'Менуэт соль минор, BWV Anh. 115',
  ])
  await expect(cards.getByText('1 стр.', { exact: true })).toHaveCount(3)
})

test('Танцы · из бесплатной классики к тетради и обратно к нужному менуэту', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/?maxPrice=0')
  const shelf = page.getByRole('region', { name: 'Новое в классике' })
  await shelf.getByRole('button', { name: /Все сборники/ }).click()
  const program = shelf.getByRole('link', { name: /Шесть менуэтов и мюзет/ })
  await expect(program).toContainText('7 пьес')
  await program.press('Enter')
  await expect(page).toHaveURL('/?collection=dance-steps')
  const cards = page.getByRole('article')
  await expect(cards.locator('h3')).toHaveText([
    /BWV Anh\. 114$/,
    /BWV Anh\. 115$/,
    /BWV Anh\. 113$/,
    /BWV Anh\. 116$/,
    'Менуэт ре минор',
    'Менуэт II ре мажор (Трио)',
    /BWV Anh\. 126$/,
  ])
  await expect(cards.getByText('1 стр.', { exact: true })).toHaveCount(7)
  await expect(cards.nth(2).getByRole('link')).toHaveCount(0)
  await cards.nth(2).getByRole('heading').getByRole('button').press('Enter')
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(123))
  const dialog = page.getByRole('dialog')
  const related = dialog.getByRole('navigation', { name: 'В сборниках' })
  await expect(related.getByRole('link')).toHaveCount(1)
  await related.getByRole('link', { name: /Из тетради Анны Магдалены/ }).press('Enter')
  await expect(page).toHaveURL('/?collection=anna-magdalena')
  await expect(cards).toHaveCount(10)
  await expect(cards.first()).toContainText('BWV Anh. 113')
  await expect(cards.nth(7)).toContainText('BWV Anh. 126')
  await page.goBack()
  await expect(dialog).toContainText('BWV Anh. 113')
  await page.goBack()
  await expect(cards).toHaveCount(7)
  await expect(cards.getByRole('link', { name: 'Кристиан Петцольд' })).toHaveCount(2)
  await cards.nth(5).getByRole('link', { name: 'Георг Фридрих Гендель' }).press('Enter')
  await expect(page).toHaveURL('/?composer=handel')
  await expect(cards).toHaveCount(classics.filter((s) => s.composer === 'Георг Фридрих Гендель').length)
  await expect(page.getByRole('link', { name: 'Эйлсфордские пьесы' })).toHaveAttribute(
    'href',
    '/?collection=aylesford',
  )
  await page.getByRole('link', { name: 'Шесть менуэтов и мюзет' }).click()
  await expect(page).toHaveURL('/?collection=dance-steps')
})

test('Танцы · на 49 клавишах доступны первые пять менуэтов и мюзет', async ({ page }) => {
  await page.goto('/?collection=dance-steps&keys=36-84')
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(6)
  await expect(cards.filter({ hasText: 'Трио' })).toHaveCount(0)
  await expect(cards.last()).toContainText('Мюзет ре мажор, BWV Anh. 126')
  await page.getByLabel('Сложность', { exact: true }).selectOption('1')
  await expect(cards).toHaveCount(5)
  await expect(cards.last()).toContainText('Менуэт ре минор')
})

test('Патетическая соната · из второй части открывается очередь от вступления до рондо', async ({ page }) => {
  await page.goto('/?score=' + demoId(36))
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /Патетическая соната/ })
    .click()
  await expect(page).toHaveURL(/collection=pathetique/)
  const movements = [
    'Патетическая соната. I. Grave — Allegro molto e con brio',
    'Патетическая соната. II. Adagio cantabile',
    'Патетическая соната. III. Rondo',
  ]
  await expect(page.getByRole('article').locator('h3')).toHaveText(movements)
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toContainText(movements[0])
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog', { name: 'Очередь прослушивания' })
  await expect(queue.getByRole('listitem').locator('b')).toHaveText(movements)
})

test('Бетховен · три сонаты на полке и очередь обеих частей сонаты № 27', async ({ page }) => {
  await page.goto('/')
  const shelf = page.getByRole('region', { name: 'Циклы и сборники' })
  await shelf.getByRole('button', { name: /Все сборники/ }).click()
  await expect(shelf.getByRole('link', { name: /Соната № 6, соч\. 10 № 2/ })).toContainText('3 части')
  await expect(shelf.getByRole('link', { name: /Соната № 24, соч\. 78/ })).toContainText('2 части')
  const sonata = shelf.getByRole('link', { name: /Соната № 27, соч\. 90/ })
  await expect(sonata).toContainText('2 части')
  await sonata.click()
  await expect(page).toHaveURL('/?collection=beethoven-op-90')
  const titles = ['Соната № 27. I. Mit Lebhaftigkeit', 'Соната № 27. II. Nicht zu geschwind']
  const cards = page.getByRole('article')
  await expect(cards.locator('h3')).toHaveText(titles)
  await expect(cards.getByText('Бесплатно', { exact: true })).toHaveCount(2)
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog', { name: 'Очередь прослушивания' })
  await expect(queue.getByRole('listitem').locator('b')).toHaveText(titles)
})

test('Бетховен · пропуски видны на полке, в очереди первой сонаты идут части I, III и IV', async ({
  page,
}) => {
  await page.goto('/?maxPrice=0')
  const shelf = page.getByRole('region', { name: 'Новое в классике' })
  await shelf.getByRole('button', { name: /Все сборники/ }).click()
  const first = shelf.getByRole('link', { name: /Соната № 1\. Части I, III и IV/ })
  await expect(first).toContainText('без II части')
  await expect(shelf.getByRole('link', { name: /Соната № 5\. Части I и III/ })).toContainText('без II части')
  await expect(shelf.getByRole('link', { name: /Соната № 17 «Буря»\. Части I и II/ })).toContainText(
    'без III части',
  )
  await expect(shelf.getByRole('link', { name: /Два цикла вариаций/ })).toHaveAttribute(
    'href',
    '/?collection=beethoven-variations',
  )
  await first.click()
  await expect(page).toHaveURL('/?collection=beethoven-op-2-1')
  const titles = [
    'Соната № 1. I. Allegro',
    'Соната № 1. III. Menuetto. Allegretto',
    'Соната № 1. IV. Prestissimo',
  ]
  await expect(page.getByRole('article').locator('h3')).toHaveText(titles)
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog', { name: 'Очередь прослушивания' })
  await expect(queue.getByRole('listitem').locator('b')).toHaveText(titles)
})

test('Моцарт · из Adagio к полной сонате KV 457 в порядке трёх частей', async ({ page }) => {
  await page.goto('/?score=' + demoId(71))
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /Соната до минор, KV 457/ })
    .click()
  await expect(page).toHaveURL('/?collection=mozart-kv457')
  const titles = [
    'Соната до минор, KV 457. I. Molto allegro',
    'Соната до минор, KV 457. II. Adagio',
    'Соната до минор, KV 457. III. Allegro assai',
  ]
  const cards = page.getByRole('article')
  await expect(cards.locator('h3')).toHaveText(titles)
  await expect(cards.getByText('Бесплатно', { exact: true })).toHaveCount(3)
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toContainText(titles[0])
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog', { name: 'Очередь прослушивания' })
  await expect(queue.getByRole('listitem').locator('b')).toHaveText(titles)
})

test('Шуберт · два цикла экспромтов и перелистывание второго экспромта D 935', async ({ page }) => {
  await page.goto('/?composer=schubert')
  await expect(page.getByRole('link', { name: 'Четыре экспромта', exact: true })).toHaveAttribute(
    'href',
    '/?collection=impromptus',
  )
  await page.getByRole('link', { name: 'Четыре экспромта, D 935' }).click()
  await expect(page).toHaveURL('/?collection=schubert-d935')
  const cover = page.locator('.cycle-hero > .art')
  await expect(cover).toHaveCSS('background-image', /\/covers\.webp/)
  await expect(cover).toHaveCSS('background-size', '400% 300%')
  const cards = page.getByRole('article')
  await expect(cards.locator('h3')).toHaveText([/D 935 № 1$/, /D 935 № 2$/, /D 935 № 3$/, /D 935 № 4$/])
  await expect(cards.getByText('Бесплатно', { exact: true })).toHaveCount(4)
  await cards.nth(1).getByRole('heading').getByRole('button').click()
  const reader = page.getByRole('region', { name: 'Просмотр нот' })
  await expect(reader.getByRole('img', { name: 'Страница 1 из 6' })).toBeVisible({ timeout: 15000 })
  await expect(reader.getByRole('button', { name: 'Листать за музыкой' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await reader.getByRole('button', { name: 'Следующая страница' }).click()
  await expect(reader.getByRole('img', { name: 'Страница 2 из 6' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Какую партию слушать' })).toHaveCount(0)
})

test('Регтаймы · из учебной версии доступны оригиналы в хронологическом порядке', async ({ page }) => {
  await page.goto('/?score=' + demoId(104))
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /Регтаймы Джоплина/ })
    .click()
  await expect(page).toHaveURL(/collection=joplin-rags/)
  const cards = page.getByRole('article')
  await expect(cards.locator('h3')).toHaveText([
    'Регтайм «Кленовый лист»',
    'Peacherine Rag',
    'Sun Flower Slow Drag',
    'Артист эстрады (The Entertainer)',
    'Search-Light Rag',
    'Sugar Cane',
    'Pineapple Rag',
    'Утешение (Solace)',
  ])
  await expect(cards.nth(2)).toContainText('Скотт Джоплин и Скотт Хейден')
  await cards.nth(3).getByRole('heading').getByRole('button').click()
  await expect(page).toHaveURL(new RegExp(demoId(22)))
})

test('Финалы сонат · от третьей части «Патетической» к пяти финалам и обратно', async ({ page }) => {
  const movements = [
    'Соната № 19. II. Rondo. Allegro',
    'Соната № 20. II. В темпе менуэта',
    'Патетическая соната. III. Rondo',
    '«Аппассионата», соч. 57. III. Allegro ma non troppo — Presto',
    'Соната № 2, соч. 35. IV. Финал. Presto',
  ]
  const cards = page.getByRole('article')
  const related = page.getByRole('dialog').getByRole('navigation', { name: 'В сборниках' })
  await page.goto('/?collection=pathetique')
  await cards.getByRole('button', { name: movements[2], exact: true }).click()
  await expect(related.getByRole('link')).toHaveCount(1)
  await related.getByRole('link', { name: /Финалы сонат/ }).press('Enter')
  await expect(page).toHaveURL('/?collection=sonata-finales')
  await expect(cards.locator('h3')).toHaveText(movements)
  await page.getByRole('button', { name: 'Слушать подряд' }).click()
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog', { name: 'Очередь прослушивания' })
  await expect(queue.getByRole('listitem').locator('b')).toHaveText(movements)
  await page.keyboard.press('Escape')
  await cards.getByRole('button', { name: movements[2], exact: true }).click()
  await expect(related.getByRole('link')).toHaveCount(1)
  await related.getByRole('link', { name: /Патетическая соната/ }).click()
  await expect(page).toHaveURL('/?collection=pathetique')
  await expect(cards).toHaveCount(3)
})

test('Финалы сонат · с полки к Шопену и обратно в общий сборник', async ({ page }) => {
  await page.goto('/?maxPrice=0')
  const shelf = page.getByRole('region', { name: 'Новое в классике' })
  await shelf.getByRole('button', { name: /Все сборники/ }).click()
  const program = shelf.getByRole('link', { name: /Финалы сонат/ })
  await expect(program).toContainText('5 частей')
  await program.click()
  const cards = page.getByRole('article')
  await cards.getByRole('link', { name: 'Фридерик Шопен' }).click()
  await expect(page).toHaveURL('/?composer=chopin')
  await expect(cards).toHaveCount(classics.filter((s) => s.composer === 'Фридерик Шопен').length)
  const returnLink = page.getByRole('link', { name: 'Финалы сонат' })
  await returnLink.press('Enter')
  await expect(page).toHaveURL('/?collection=sonata-finales')
  await expect(cards).toHaveCount(5)
  await page.goBack()
  await expect(returnLink).toBeFocused()
})

test('Шопен · этюды идут по опусам, два этюда фа минор открываются отдельно', async ({ page }) => {
  await page.goto('/?collection=chopin-etudes')
  const cards = page.getByRole('article')
  await expect(cards.locator('h3')).toHaveText([
    /соч\. 10 № 1$/,
    /соч\. 10 № 2$/,
    /соч\. 10 № 5$/,
    'Этюд фа минор, соч. 10 № 9',
    /соч\. 10 № 12$/,
    'Этюд фа минор, соч. 25 № 2',
  ])
  for (const [index, n] of [
    [3, 199],
    [5, 200],
  ]) {
    await cards.nth(index).getByRole('heading').getByRole('button').click()
    await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(n))
    await expect(page.getByRole('dialog').getByRole('group', { name: 'Какую партию слушать' })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
})

test('В поиске все части сонаты играют по порядку, фильтр не добавляет пропущенные части', async ({
  page,
}) => {
  await page.goto('/?q=Патетическая')
  const ordered = page.getByRole('button', { name: 'Слушать по порядку' })
  await ordered.click()
  await page.getByRole('button', { name: 'Открыть очередь' }).click()
  const queue = page.getByRole('dialog').getByRole('listitem')
  await expect(queue.locator('b')).toHaveText([/I\. Grave/, /II\. Adagio/, /III\. Rondo/])
  await page.keyboard.press('Escape')
  await page.getByLabel('Жанр', { exact: true }).selectOption('dramatic')
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(ordered).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Слушать подряд' })).toBeVisible()
})
