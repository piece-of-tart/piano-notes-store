import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'

declare global {
  interface Window {
    testScreen: {
      requests: string[]
      releases: number
      mode: 'allow' | 'deny' | 'delay'
      visible: (visible: boolean) => void
      grant: () => void
      revoke: () => void
    }
  }
}

// The browser host may not have battery management or a physical screen.
// Simulate the OS at the Wake Lock API boundary only.
async function setup(page: Page, number: number) {
  await page.addInitScript(() => {
    const state = (window.testScreen = {
      requests: [] as string[],
      releases: 0,
      mode: 'allow' as Window['testScreen']['mode'],
      visible(visible: boolean) {
        Object.defineProperty(document, 'visibilityState', {
          value: visible ? 'visible' : 'hidden',
          configurable: true,
        })
        document.dispatchEvent(new Event('visibilitychange'))
      },
      grant() {},
      revoke() {},
    })
    class Lock extends EventTarget {
      released = false
      async release() {
        if (this.released) return
        this.released = true
        state.releases++
        this.dispatchEvent(new Event('release'))
      }
    }
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        async request(type: string) {
          state.requests.push(type)
          if (state.mode === 'deny') throw new DOMException('Power saving', 'NotAllowedError')
          if (state.mode === 'delay')
            await new Promise<void>((done) => {
              state.grant = done
            })
          const lock = new Lock()
          state.revoke = () => void lock.release()
          return lock
        },
      },
    })
  })
  const tracks: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/full.json')) tracks.push(request.url())
  })
  await page.goto('/?score=' + demoId(number))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const open = button('Настройки чтения')
  const panel = page.getByRole('dialog', { name: 'Настройки чтения', exact: true })
  const screen = panel.getByRole('switch', { name: 'Не гасить экран' })
  const only = button('Только ноты')
  const restore = button('Вернуть панель')
  const stats = () => page.evaluate(() => [window.testScreen.requests.length, window.testScreen.releases])
  return { button, open, panel, screen, only, restore, tracks, stats }
}

test('Только ноты · сохранить масштаб и перелистывание, вернуть панель с клавиатуры', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  const { button, open, panel, screen, only, restore, tracks, stats } = await setup(page, 103)
  await button('Ноты на весь экран').click()
  await button('Показать ноты по ширине').click()
  await button('Запомнить страницу').click()
  await button('Следующая страница').click()
  await expect(page.getByRole('img', { name: 'Страница 2 из 4' })).toBeVisible()
  const tools = page.locator('.reader-tools')
  expect(await tools.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.setViewportSize({ width: 740, height: 375 })
  const view = page.getByRole('group', { name: 'Страница нот' })
  await expect.poll(() => view.evaluate((el) => el.scrollHeight)).toBeGreaterThan(900)
  const height = await view.evaluate((el) => el.clientHeight)
  await open.press('Enter')
  await expect(panel).toBeVisible()
  expect(await stats()).toEqual([0, 0])
  await screen.press('Space')
  await expect(screen).toBeChecked()
  await only.press('Enter')
  await expect(restore).toBeFocused()
  await expect(button('Листать за музыкой')).toHaveCount(0)
  await expect(button('Показать весь лист')).toHaveCount(0)
  await expect.poll(() => view.evaluate((el) => el.clientHeight)).toBeGreaterThan(height)
  await restore.press('PageDown')
  await expect(page.getByRole('img', { name: 'Страница 3 из 4' })).toBeVisible()
  await button('Предыдущая страница').click()
  await expect(page.getByRole('img', { name: 'Страница 2 из 4' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button('Показать весь лист')).toBeVisible()
  await expect(button('Листать за музыкой')).toHaveAttribute('aria-pressed', 'false')
  await open.press('Enter')
  await expect(screen).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(open).toBeFocused()
  expect(await stats()).toEqual([1, 0])
  await page.keyboard.press('Escape')
  await expect(button('Ноты на весь экран')).toBeFocused()
  await expect.poll(stats).toEqual([1, 1])
  expect(tracks).toEqual([])
})

test('Чтение с листа · экран без звука, скрытая вкладка, отзыв разрешения и повторный запрос', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  const { button, open, screen, only, restore, stats, tracks } = await setup(page, 123)
  await button('Чтение с листа').click()
  await button('Такты 5–8').click()
  await open.click()
  await screen.click()
  await expect(screen).toBeChecked()
  expect(await page.evaluate(() => window.testScreen.requests)).toEqual(['screen'])
  await only.click()
  await expect(button('Свериться в дуэте')).toHaveCount(0)
  await expect(page.getByRole('img', { name: 'Такты 5–8 · страница 1' })).toBeVisible()
  await page.evaluate(() => window.testScreen.visible(false))
  expect(await stats()).toEqual([1, 1])
  await page.evaluate(() => {
    window.testScreen.visible(true)
    window.testScreen.visible(true)
  })
  await expect.poll(stats).toEqual([2, 1])
  await page.evaluate(() => window.testScreen.revoke())
  await restore.click()
  await open.click()
  await expect(screen).not.toBeChecked()
  await expect(screen).toHaveAccessibleDescription(/Экран может погаснуть/)
  await page.evaluate(() => {
    window.testScreen.visible(false)
    window.testScreen.visible(true)
  })
  expect(await stats()).toEqual([2, 2])
  await screen.click()
  await expect(screen).toBeChecked()
  await screen.click()
  await expect.poll(stats).toEqual([3, 3])
  await screen.click()
  await button('Закрыть настройки').click()
  await button('Выйти из чтения с листа').click()
  await expect.poll(stats).toEqual([4, 4])
  expect(tracks).toEqual([])
})

test('Экран · отказ, запоздалый ответ и браузер без поддержки', async ({ page }) => {
  const { button, open, screen, only, restore, stats } = await setup(page, 13)
  await page.evaluate(() => {
    window.testScreen.mode = 'deny'
  })
  await button('Ноты на весь экран').click()
  await open.click()
  await screen.click()
  await expect(screen).toHaveAccessibleDescription(/не разрешил/)
  await expect(screen).not.toBeChecked()
  await page.evaluate(() => {
    window.testScreen.mode = 'delay'
  })
  await screen.click()
  await expect(screen).toHaveAccessibleDescription(/Ждём разрешения/)
  await button('Закрыть настройки').click()
  await button('Выйти из полноэкранного режима').click()
  await expect(button('Ноты на весь экран')).toBeVisible()
  await page.evaluate(() => window.testScreen.grant())
  await expect.poll(stats).toEqual([2, 1])
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'wakeLock', { value: undefined })
  })
  await button('Ноты на весь экран').click()
  await open.click()
  await expect(screen).toBeDisabled()
  await expect(screen).toHaveAccessibleDescription(/не поддерживает/)
  await only.click()
  await expect(restore).toBeVisible()
  expect(await stats()).toEqual([2, 1])
})

test('Только ноты · сохранить паузу в дуэте и подсветку', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 375 })
  const { button, open, only, restore, tracks } = await setup(page, 106)
  await button('Ноты на весь экран').click()
  await button('Увеличить такты 1–4').click()
  await button('Сыграть правой под бас').click()
  await expect(page.getByRole('group', { name: 'Дуэт · такты 1–4' })).toContainText('Слушайте обе руки')
  await open.click()
  await only.click()
  const music = page.getByRole('group', { name: 'Управление музыкой' })
  const pause = music.getByRole('button', { name: /^Пауза —/ })
  await pause.focus()
  // The card's inline transport stays mounted under the native modal.
  // It must not be possible to move focus to it while playing from the sheet.
  await page
    .getByRole('region', { name: 'MIDI-плеер' })
    .getByRole('button', { name: /^Пауза —/ })
    .evaluate((el) => el.focus())
  await expect(pause).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(music).toContainText('Пауза в дуэте')
  await expect(page.locator('.phrase-overlay [data-bar]')).toBeVisible()
  await restore.press('Enter')
  await expect(button('Продолжить дуэт')).toBeVisible()
  await expect(button('Снова с образцом')).toBeVisible()
  expect(tracks).toHaveLength(1)
})
