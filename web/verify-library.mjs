// Optional exhaustive render check for a running, freshly seeded storefront.
// No logins, database updates, test orders, or writes to the storage bucket.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { demoLibrary } from './verify-search.mjs'

const baseURL = process.env.PIANO_TEST_URL ?? 'http://127.0.0.1:8080'
const { editions } = await demoLibrary()
const free = editions.filter((e) => e.price === 0)
const paid = editions.filter((e) => e.price > 0)
assert.equal(paid.length, 12)

// Count the local source pages independently of both API responses.
let expectedPages = 0
let initialPages = 0
for (const { number, base, pages } of free) {
  const dir = base ? 'arrangements' : 'classical'
  const path = new URL('../internal/media/' + dir + '/' + number + '.pdf', import.meta.url)
  const pdf = getDocument({ data: new Uint8Array(readFileSync(path)) })
  try {
    const count = (await pdf.promise).numPages
    assert.equal(pages, count, path.href)
    expectedPages += count
    if (number <= 105) initialPages += count
  } finally {
    await pdf.destroy()
  }
}
assert.equal(free.filter((e) => e.number <= 105).length, 93)
assert.equal(initialPages, 245)

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const context = await browser.newContext({
    baseURL,
    locale: 'ru-RU',
    viewport: { width: 1080, height: 850 },
  })
  const issues = []
  context.on('page', (page) => {
    page.on('pageerror', (e) => issues.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') issues.push(m.text().slice(0, 200))
    })
  })
  let pages = 0
  // Check visible canvas pixels after the full render, not just HTTP status.
  async function checkSheets() {
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    while (free.length) {
      const { id, pages: count } = free.pop()
      const meta = await (await context.request.get('/api/scores/' + id)).json()
      assert.equal(meta.id, id)
      assert.equal(meta.pages, count, id)
      assert.equal(meta.owned, true, id)
      assert.equal(meta.price, 0, id)
      await page.goto('/?score=' + id, { waitUntil: 'domcontentloaded' })
      const reader = page.getByRole('region', { name: 'Просмотр нот' })
      for (let n = 1; n <= meta.pages; ++n) {
        if (n > 1) await reader.getByRole('button', { name: 'Следующая страница' }).click()
        const canvas = reader.getByRole('img', { name: 'Страница ' + n + ' из ' + meta.pages, exact: true })
        const hasInk = await canvas.evaluate((c) => {
          const pix = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
          let ink = 0
          for (let offset = 0; offset < pix.length; offset += 32) {
            if (pix[offset] < 140 && pix[offset + 3] === 255 && ++ink >= 50) return true
          }
          return false
        })
        assert.ok(hasInk, 'Blank page ' + n + ' in ' + id)
        pages++
      }
    }
    await page.close()
  }
  await Promise.all([checkSheets(), checkSheets(), checkSheets()])
  assert.equal(pages, expectedPages)
  const guest = await context.newPage()
  const restricted = []
  guest.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (/\/(full\.json|pdf|midi)$/.test(path)) restricted.push(path)
  })
  for (const { id } of paid) {
    await guest.goto('/?score=' + id, { waitUntil: 'domcontentloaded' })
    const preview = guest.getByRole('dialog').getByRole('img', { name: /Фрагмент нот/ })
    assert.equal(
      await preview.evaluate(async (i) => {
        await i.decode()
        return i.naturalHeight
      }),
      600,
      id,
    )
  }
  assert.deepEqual(restricted, [])
  assert.deepEqual(issues, [])
  console.log('Проверено ' + pages + ' бесплатных страниц и ' + paid.length + ' платных превью.')
} finally {
  await browser.close()
}
