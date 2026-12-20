import { expect, test } from '@playwright/test'

declare global {
  interface Window {
    pianoStereo(): { left: number; right: number; difference: number }
  }
}

const samples = '**/piano/**'

test('Рояль · загрузка по клику, повтор после ошибки, стереосигнал и пауза', async ({ page }) => {
  // Tap each channel separately. A single analyser would mix the two down to mono.
  await page.addInitScript(() => {
    window.AudioContext = class extends AudioContext {
      override createWaveShaper() {
        const output = super.createWaveShaper()
        const split = output.connect(this.createChannelSplitter(2))
        const a = this.createAnalyser()
        const b = this.createAnalyser()
        split.connect(a, 0)
        split.connect(b, 1)
        const l = new Float32Array(a.fftSize)
        const r = new Float32Array(b.fftSize)
        window.pianoStereo = () => {
          a.getFloatTimeDomainData(l)
          b.getFloatTimeDomainData(r)
          let left = 0,
            right = 0,
            difference = 0
          for (let i = 0; i < l.length; i++) {
            left = Math.max(left, Math.abs(l[i]))
            right = Math.max(right, Math.abs(r[i]))
            difference = Math.max(difference, Math.abs(l[i] - r[i]))
          }
          return { left, right, difference }
        }
        return output
      }
    }
  })

  let requests = 0
  await page.route(samples, (route) => {
    requests++
    return route.fulfill({ status: 503 })
  })
  await page.goto('/')
  const item = page.getByRole('article').filter({ hasText: 'Лунная дорожка' })
  const play = item.getByRole('button', { name: /Слушать/ })
  await expect(play).toBeVisible()
  expect(requests).toBe(0)
  await play.click()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(requests).toBeGreaterThan(0)

  await page.unroute(samples)
  await item.getByRole('button', { name: /Повторить/ }).click()
  const stereo = () => page.evaluate(() => window.pianoStereo())
  await expect.poll(async () => Math.min(...Object.values(await stereo()))).toBeGreaterThan(0.001)
  await item.getByRole('button', { name: /Пауза/ }).click()
  await expect.poll(stereo).toEqual({ left: 0, right: 0, difference: 0 })
})

test('Рояль · закрытие плеера отменяет незавершённую загрузку', async ({ page }) => {
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(samples, async (route) => {
    await hold
    await route.continue()
  })
  await page.goto('/')
  const request = page.waitForRequest(samples)
  await page.getByRole('button', { name: 'Слушать — Лунная дорожка' }).click()
  const first = await request
  await Promise.all([
    page.waitForEvent('requestfailed', { predicate: (req) => req === first, timeout: 5000 }),
    page.getByLabel('Закрыть плеер').click().finally(release),
  ])
  await expect(page.getByRole('region', { name: 'MIDI-плеер' })).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
})
