import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

async function login(page: Page, role: 'seller' | 'moderator') {
  const data = { email: role + '@piano.test', password: 'piano-demo' }
  await expect(await page.request.post('/api/login', { data })).toBeOK()
  await page.goto(role === 'seller' ? '/studio' : '/moderation')
}

test('Учебный фрагмент · отметка относится к изданию и видна до покупки', async ({
  page,
  browser,
  baseURL,
}) => {
  const title = 'Пробный менуэт ' + randomUUID().slice(0, 8)
  const arranger = 'Ольга Примерова'
  const label = 'Учебный фрагмент'
  const row = (p: Page) =>
    p.getByRole('article').filter({ has: p.getByRole('heading', { name: title, exact: true }) })
  const entry = row(page)
  const flag = page.getByRole('checkbox', { name: label, exact: true })
  const save = async () => {
    await page.getByRole('checkbox', { name: /есть права/ }).check()
    await page.getByRole('button', { name: 'Сохранить издание' }).click()
    await expect(entry.getByText('Файлы готовы', { exact: true })).toBeVisible({ timeout: 20000 })
  }
  await login(page, 'seller')
  await page.getByRole('button', { name: 'Добавить ноты' }).click()
  await page.getByLabel('Название').fill(title)
  await page.getByLabel('Композитор').fill('Демо')
  await page.getByLabel('Аранжировщик').fill(arranger)
  await page.getByLabel('Цена, ₽').fill('185')
  const file = (ext: string) =>
    fileURLToPath(new URL('../../internal/media/scores/01.' + ext, import.meta.url))
  await page.getByLabel('Ноты в PDF').setInputFiles(file('pdf'))
  await page.getByLabel('Запись MIDI').setInputFiles(file('mid'))
  await expect(flag).not.toBeChecked()
  await flag.check()
  await save()
  await expect(entry.getByText(label, { exact: true })).toBeVisible()

  // Metadata edits must support both setting and explicitly clearing the flag without new files.
  for (const checked of [false, true]) {
    await entry.getByRole('button', { name: 'Редактировать' }).click()
    await expect(page.getByLabel('Аранжировщик')).toHaveValue(arranger)
    await expect(flag).toBeChecked({ checked: !checked })
    await flag.setChecked(checked)
    await save()
    await expect(entry.getByText(label, { exact: true })).toHaveCount(checked ? 1 : 0)
  }
  await entry.getByRole('button', { name: 'Отправить на проверку' }).click()
  await expect(entry.getByText('На проверке', { exact: true })).toBeVisible()

  const moderator = await browser.newPage({ baseURL, viewport: page.viewportSize() })
  try {
    await login(moderator, 'moderator')
    const pending = row(moderator)
    await expect(pending.getByText(label, { exact: true })).toBeVisible()
    await expect(pending).toContainText(arranger)
    await pending.getByRole('button', { name: 'Одобрить' }).click()
    const approved = moderator.waitForResponse('**/api/scores/*/approve')
    await pending.getByRole('button', { name: 'Опубликовать' }).click()
    const edition = await (await approved).json()
    try {
      expect(edition).toMatchObject({ title, arranger, excerpt: true, state: 'published' })
      await page.reload()
      for (const name of ['Новая версия', 'Аранжировка']) {
        await entry.getByRole('button', { name, exact: true }).click()
        await expect(flag).toBeChecked()
        await page.getByRole('button', { name: 'Отмена' }).click()
      }

      await expect(await page.request.post('/api/logout')).toBeOK()
      await page.goto('/?q=' + encodeURIComponent(title))
      await expect(row(page)).toContainText(label)
      await page.getByRole('button', { name: title, exact: true }).click()
      const dialog = page.getByRole('dialog', { name: title })
      await expect(dialog.getByText(label).first()).toBeVisible()
      await expect(dialog.getByRole('button', { name: 'Купить ноты' })).toBeVisible()
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Длина', exact: true }).click()
      const picker = page.getByRole('dialog', { name: 'Длина пьесы' })
      await picker.getByRole('checkbox', { name: 'Без учебных фрагментов' }).check()
      await picker.getByRole('button', { name: 'Показать подходящие ноты' }).click()
      await expect(page).toHaveURL(/complete=true/)
      await expect(page.getByRole('heading', { name: 'Ничего не найдено' })).toBeVisible()

      const data = { name: 'Павел', email: randomUUID() + '@piano.test', password: 'piano-demo' }
      await expect(await page.request.post('/api/register', { data })).toBeOK()
      await page.goto('/?score=' + edition.id)
      await dialog.getByRole('button', { name: 'Купить ноты' }).click()
      const credit = label + ' · ' + arranger
      await expect(page.locator('.order-edition')).toContainText(credit)
      await page.getByRole('button', { name: 'Подтвердить оплату' }).click()
      await expect(page.getByRole('heading', { name: 'Покупка готова' })).toBeVisible()
      await expect(page.locator('.order-edition')).toContainText(credit)
      await page.goto('/orders')
      await expect(page.locator('.order-edition')).toContainText(credit)
    } finally {
      if (edition.id && edition.state === 'published') {
        const data = { reason: 'Проверка отметки завершена' }
        await expect(await moderator.request.post('/api/scores/' + edition.id + '/unlist', { data })).toBeOK()
      }
    }
  } finally {
    await moderator.close()
  }
})
