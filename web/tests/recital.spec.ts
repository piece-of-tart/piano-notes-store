import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { clock, type Schema, type Score } from '../src/shared'
import { instrument, peak } from './audio'

const favorites = async (page: Page, ids: number[], keys = '36-84') => {
  await page.goto('/favorites')
  await page.evaluate(
    ({ scores, keys }) => {
      localStorage.setItem('pianoforma.saved.guest', JSON.stringify(scores))
      localStorage.setItem('pianoforma.instrument', keys)
    },
    { scores: ids.map(demoId), keys },
  )
  await page.reload()
}
const program = (page: Page) => page.getByRole('region', { name: 'Программа выступления' })
const toggle = (page: Page) => program(page).getByRole('button', { name: /Подобрать вторую пьесу/ })

test('Программа · три минуты с паузой, фильтр, бесплатные ноты и очередь после превью', async ({ page }) => {
  const queries: URL[] = []
  const batches: Promise<Schema['Catalog']>[] = []
  page.on('response', (res) => {
    const url = new URL(res.url())
    if (url.pathname === '/api/scores' && url.searchParams.has('maxDuration')) batches.push(res.json())
  })
  const protectedFiles: string[] = []
  const recordings: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname === '/api/scores' && url.searchParams.has('maxDuration')) queries.push(url)
    if (url.pathname.includes('/api/media/' + demoId(2) + '/') && !url.pathname.includes('preview'))
      protectedFiles.push(url.pathname)
    if (/(preview|full)\.json$/.test(url.pathname)) recordings.push(url.pathname)
  })
  await instrument(page)
  await favorites(page, [2, 101])
  const panel = program(page)
  await expect(toggle(page)).toBeVisible()
  expect(queries).toHaveLength(0)
  await toggle(page).click()
  const choices = panel.getByRole('article')
  await expect(choices).toHaveCount(2)
  const pages = await Promise.all(batches)
  const pool = pages.flatMap((p) => p.items)
  expect(pool).toHaveLength(pages[0].total)
  expect(queries).toHaveLength(Math.ceil(pool.length / 100))
  expect(Object.fromEntries(queries[0].searchParams)).toEqual({
    level: '1',
    maxPrice: '0',
    complete: 'true',
    keys: '36-84',
    maxDuration: '69',
    limit: '100',
    page: '1',
    sort: 'asc',
  })
  const first = choices.first()
  await expect(panel.getByLabel('Первая пьеса').locator('option')).toHaveCount(1)
  await expect(panel).toContainText('только превью')
  // Kyoto is calm and bright. New editions can outrank the original
  // polonaise, so verify the strongest contrast and the full timing budget.
  const kyoto: Score = await (await page.request.get('/api/scores/' + demoId(2))).json()
  const available = 180000 - kyoto.durationMs - 15000
  const suitable = pool
    .filter(
      ({ genres, durationMs }) =>
        durationMs <= available &&
        ((!genres.includes('calm') && (genres.includes('energetic') || genres.includes('horror'))) ||
          (!genres.includes('bright') && (genres.includes('dramatic') || genres.includes('horror')))),
    )
    .sort((a, b) => b.durationMs - a.durationMs || a.id.localeCompare(b.id))
  expect(suitable.some((s) => s.id === demoId(32))).toBe(true)
  const best = suitable[0]
  const alternative = suitable.find((s) => s.composer !== best.composer)!
  for (const [index, s] of [best, alternative].entries()) {
    const choice = choices.nth(index)
    await expect(choice).toHaveAccessibleName(s.title)
    const remaining = available - s.durationMs
    const total = 180000 - Math.floor(remaining / 1000) * 1000
    await expect(choice).toContainText('С паузой ' + clock(total) + ' · запас ' + clock(remaining))
  }
  expect(recordings).toEqual([])
  await first.getByRole('button', { name: 'Открыть ноты' }).click()
  await expect(page).toHaveURL('/favorites?score=' + best.id)
  await expect(page.getByRole('button', { name: 'Скачать PDF' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/favorites')
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true')
  await first.getByRole('button', { name: 'Слушать пару' }).click()
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  expect(recordings[0]).toContain('/' + demoId(2) + '/preview.json')
  await page.getByLabel('Следующая пьеса').click()
  await expect.poll(() => recordings[1]).toContain('/' + best.id + '/full.json')
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  expect(protectedFiles).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('Программа · точность до миллисекунды, ошибка каталога, другая клавиатура и нехватка времени', async ({
  page,
}) => {
  await favorites(page, [29, 2])
  await page.route(
    /\/api\/scores\?.*maxDuration=/,
    (r) => r.fulfill({ status: 503, json: { error: 'Временно' } }),
    { times: 1 },
  )
  await toggle(page).click()
  const panel = program(page)
  await expect(panel.getByRole('alert')).toContainText('Не удалось проверить каталог')
  const retry = page.waitForRequest(/\/api\/scores\?.*maxDuration=/)
  await panel.getByRole('button', { name: 'Повторить подбор' }).click()
  expect(new URL((await retry).url()).searchParams.get('maxDuration')).toBe('119')
  const chopin = panel.getByRole('article').filter({ hasText: 'Прелюдия ми минор' })
  await expect(chopin).toContainText('С паузой 3:00 · запас 0:00')
  const pause = panel.getByLabel('Пауза между пьесами')
  await pause.selectOption('30000')
  await expect(panel.getByRole('article')).toHaveCount(2)
  await expect(chopin).toHaveCount(0)
  await pause.selectOption('0')
  await expect(panel.getByRole('article').first()).toContainText('Вместе')
  await panel.getByLabel('Первая пьеса').selectOption(demoId(2))
  const time = panel.getByLabel('Время выступления')
  await time.selectOption('1')
  await expect(panel).toContainText('не осталось времени')
  await expect(panel.getByRole('article')).toHaveCount(0)
  await time.selectOption('5')
  await expect(panel.getByRole('article')).toHaveCount(2)
  await panel.getByLabel('Диапазон клавиатуры').selectOption('custom')
  await panel.getByLabel('Нижняя нота').selectOption('48')
  await expect(panel).toContainText('выходит за диапазон')
  await expect(panel.getByRole('article')).toHaveCount(0)
  await panel.getByLabel('Диапазон клавиатуры').selectOption('21-108')
  await expect(panel.getByRole('article')).toHaveCount(2)
  await expect(panel.getByLabel('Первая пьеса')).toHaveValue(demoId(2))
  await toggle(page).click()
  await expect(panel.getByRole('article')).toHaveCount(0)
  await toggle(page).click()
  await expect(time).toHaveValue('5')
  await expect(pause).toHaveValue('0')
  await expect(panel.getByLabel('Первая пьеса')).toHaveValue(demoId(2))
})

test('Избранное · проба и два перехода назад сохраняют исходный список, фрагмент не образует программу', async ({
  page,
}) => {
  await favorites(page, [101])
  await expect(page.getByRole('button', { name: 'К Элизе, WoO 59', exact: true })).toBeVisible()
  await expect(toggle(page)).toHaveCount(0)
  await favorites(page, [2])
  await page.getByRole('button', { name: 'Сады Киото', exact: true }).click()
  await expect(page).toHaveURL('/favorites?score=' + demoId(2))
  await page.getByRole('button', { name: /Попробовать приём бесплатно/ }).click()
  await expect(page.getByRole('region', { name: /Проба за инструментом/ })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('dialog', { name: 'Сады Киото' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/favorites')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false')
})
