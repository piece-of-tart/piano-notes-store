import { expect, test } from '@playwright/test'
import { demoId } from '../src/collections'
import { practiceKey } from '../src/player/practice'
import { instrument, peak } from './audio'

test('Бесплатные миниатюры · 10 разборов без регистрации и без перезаписи занятия', async ({ page }) => {
  await instrument(page)
  const dialog = page.getByRole('dialog')
  const steps = dialog.getByRole('group', { name: 'Разбор пьесы' }).getByRole('button')
  const position = dialog.getByLabel('Позиция', { exact: true })
  const hand = dialog.getByRole('group', { name: 'Какую партию слушать' })
  const prior = JSON.stringify({ start: 2000, end: 5000, speed: 1, updatedAt: 12345 })
  await page.addInitScript(({ keys, prior }) => keys.forEach((key) => localStorage.setItem(key, prior)), {
    keys: [123, 124, 125, 126, 127].map((n) => practiceKey('guest', demoId(n))),
    prior,
  })
  for (const [number, firstEnd, middleStart, middleEnd] of [
    [123, 6000, 6000, 12000],
    [124, 5760, 5760, 11520],
    [125, 10000, 10000, 20000],
    [126, 4000, 8000, 12000],
    [127, 4364, 8727, 13091],
  ]) {
    const id = demoId(number)
    await test.step('Издание №' + number, async () => {
      await page.goto('/?score=' + id)
      await expect(dialog.getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible()
      await expect(steps).toHaveCount(2)
      await expect(dialog.getByText('После покупки', { exact: false })).toHaveCount(0)
      for (const [index, start, end] of [
        [0, 0, firstEnd],
        [1, middleStart, middleEnd],
      ]) {
        await steps.nth(index).click()
        await expect(position).toHaveAttribute('min', String(start))
        await expect(position).toHaveAttribute('max', String(end))
        await expect(dialog.getByLabel('Скорость')).toHaveValue('0.75')
        const solo = hand.getByRole('button', { name: index ? 'Правая' : 'Левая', exact: true })
        await solo.click()
        await expect(solo).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
        await steps.nth(index).click()
        await expect(steps.nth(index)).toHaveAccessibleName(/Продолжить повтор/)
        await expect.poll(() => peak(page)).toBe(0)
      }
      await dialog.getByRole('button', { name: 'Выйти из примера' }).click()
      expect(await page.evaluate((k) => localStorage.getItem(k), practiceKey('guest', id))).toBe(prior)
      await dialog.getByText(/Источник нот · Mutopia/).click()
      const citation = dialog.getByRole('link', { name: /Каталог BWV/ })
      await expect(citation).toHaveCount([123, 124, 126].includes(number) ? 1 : 0)
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    })
  }
})

test('Сравнение менуэтов · три группы пьес, вход в ноты и остановка при фильтрации', async ({ page }) => {
  await instrument(page)
  const comparison = page.getByRole('region', { name: 'Сравнить менуэты на слух' })
  const play = comparison.getByRole('button', { name: /Послушать начало/ })
  const stop = comparison.getByRole('button', { name: /Остановить начало/ })
  const dialog = page.getByRole('dialog')
  const heard: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/full.json')) heard.push(new URL(req.url()).pathname)
  })
  for (const [key, a, b] of [
    ['соль', 106, 124],
    ['фа', 108, 123],
    ['ре', 77, 125],
  ] as const) {
    await page.goto('/?q=' + encodeURIComponent('Менуэт ' + key + ' мажор'))
    const count = key === 'соль' ? 4 : key === 'фа' ? 3 : 2
    await expect(play).toHaveCount(count)
    await expect(page.getByRole('article')).toHaveCount(count)
    await play.first().press('Enter')
    await expect(stop).toHaveCount(1)
    await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
    await play.first().click()
    await expect
      .poll(() => heard.slice(-2))
      .toEqual([a, b].map((n) => '/api/media/' + demoId(n) + '/full.json'))
    await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
    await comparison
      .getByRole('button', { name: /Открыть ноты/ })
      .nth(1)
      .click()
    await expect(dialog.getByRole('img', { name: 'Страница 1 из 1' })).toBeVisible()
    await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(b))
    await expect.poll(() => peak(page)).toBe(0)
    await page.goBack()
    await expect(dialog).toHaveCount(0)
    await expect(play).toHaveCount(count)
    if (key === 'фа') {
      await comparison.getByRole('button', { name: /Послушать начало — Гендель/ }).click()
      await expect.poll(() => heard.at(-1)).toBe('/api/media/' + demoId(157) + '/full.json')
      await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
      await stop.click()
    }
    if (key === 'соль') {
      for (const [composer, number] of [
        ['Гайдн', 46],
        ['Бетховен', 87],
      ] as const) {
        await comparison.getByRole('button', { name: new RegExp('Послушать начало — ' + composer) }).click()
        await expect.poll(() => heard.at(-1)).toBe('/api/media/' + demoId(number) + '/full.json')
        await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
      }
      await stop.click()
      await expect.poll(() => peak(page)).toBe(0)
      await page.getByLabel('Сложность', { exact: true }).selectOption('1')
      await expect(play).toHaveCount(2)
      await expect(comparison).not.toContainText('Гайдн')
    }
  }
  await play.first().click()
  await expect(stop).toHaveCount(1)
  await expect.poll(() => peak(page)).toBeGreaterThan(0.001)
  await page.getByRole('searchbox').fill('Менуэт ре мажор Трио')
  await expect(comparison).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect.poll(() => peak(page)).toBe(0)
  // Both Handel scores reach A1. Only the first fits the level filter.
  await page.goto('/?q=' + encodeURIComponent('Менуэт ре мажор') + '&keys=36-96')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await expect(comparison).toHaveCount(0)
  await page.goto('/?q=' + encodeURIComponent('Менуэт ре мажор') + '&level=1')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(comparison).toHaveCount(0)
})
