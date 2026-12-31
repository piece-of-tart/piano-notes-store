import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { demoId } from '../src/collections'
import { allowLateScoreResponse } from './score-requests'

const notice = (page: Page) => page.getByRole('region', { name: 'Ссылка на ноты' })
const retry = (page: Page) => notice(page).getByRole('button', { name: 'Повторить' })
async function signIn(page: Page, email: string) {
  const form = page.getByRole('dialog', { name: 'Аккаунт' })
  await form.getByLabel('Электронная почта').fill(email)
  await form.getByLabel('Пароль').fill('piano-demo')
  await form.getByRole('button', { name: 'Войти', exact: true }).click()
}

test('Старая ссылка · владелец входит и открывает купленную редакцию с тем же упражнением', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const id = demoId(1)
  const data = { name: 'Ирина', email: randomUUID() + '@piano.test', password: 'piano-demo' }
  const owner = await (await page.request.post('/api/register', { data })).json()
  const order = await page.request.post('/api/orders', { data: { scoreId: id, key: randomUUID() } })
  const payment = await page.request.post('/api/orders/' + (await order.json()).id + '/simulate', {
    data: { status: 'paid' },
  })
  expect((await payment.json()).status).toBe('paid')
  expect((await page.request.post('/api/logout')).ok()).toBe(true)

  // Only withdrawal is simulated. The API checks the actual purchase and account.
  const accounts: string[] = []
  await page.route('**/api/scores/' + id, async (route) => {
    const account = route.request().headers()['x-piano-account']
    accounts.push(account)
    if (account === 'guest') return route.fulfill({ status: 404, json: { error: 'Служебное сообщение' } })
    const response = await route.fetch()
    const score = await response.json()
    expect(score).toMatchObject({ id, owned: true })
    await route.fulfill({ response, json: { ...score, state: 'unlisted' } })
  })
  const link = '/?score=' + id + '#exercise=1.' + id + '.0.4000.75.both'
  await page.goto(link)
  const check = notice(page).getByRole('button', { name: 'Войти и проверить' })
  await expect(check).toBeVisible()
  await expect(notice(page)).not.toContainText('Служебное сообщение')
  await expect(notice(page)).not.toContainText('Лунная дорожка')
  expect(await notice(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await check.press('Enter')
  await page.keyboard.press('Escape')
  await expect(check).toBeFocused()
  await check.press('Enter')
  await signIn(page, data.email)
  const score = page.getByRole('dialog', { name: 'Лунная дорожка' })
  await expect(score.getByRole('button', { name: 'Попробовать упражнение' })).toBeVisible()
  await expect(score.getByRole('button', { name: 'Скачать PDF' })).toBeVisible()
  await expect(score.getByRole('button', { name: 'Купить ноты' })).toHaveCount(0)
  expect(accounts).toEqual(['guest', owner.id])
  await expect(page).toHaveURL(link)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL('/')
  await expect(notice(page)).toHaveCount(0)
})

test('Ссылка · после входа из шапки нет доступа, другие ноты закрываются без возврата к ошибке', async ({
  page,
}) => {
  const missing = randomUUID()
  const lookups: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/scores/' + missing)) lookups.push(request.headers()['x-piano-account'])
  })
  await page.goto('/?q=Kyoto&score=' + missing)
  await expect(notice(page)).toContainText('Если уже покупали')
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  await signIn(page, 'buyer@piano.test')
  await expect(notice(page)).toContainText('вошли в тот аккаунт')
  expect(lookups).toHaveLength(2)
  expect(lookups[0]).toBe('guest')
  expect(lookups[1]).toBeTruthy()
  expect(lookups[1]).not.toBe('guest')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Поиск нот' }).fill('Сады Киото')
  await page.getByRole('article').getByRole('button', { name: 'Сады Киото', exact: true }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('score') === demoId(2))
  await page.goBack()
  await expect(page).toHaveURL(
    (url) => !url.searchParams.has('score') && url.searchParams.get('q') === 'Сады Киото',
  )
  await expect(notice(page)).toHaveCount(0)
  expect(lookups).toHaveLength(2)
})

test('Ссылка · после обрыва, 503 и неверного ответа повтор открывает только нужный уровень', async ({
  page,
}) => {
  const id = demoId(102)
  let attempts = 0
  await page.route('**/api/scores/' + id, async (route) => {
    ++attempts
    if (attempts === 1) return route.abort('internetdisconnected')
    if (attempts === 2) return route.fulfill({ status: 503, json: { error: 'Нет сервиса' } })
    if (attempts === 3) return route.fulfill({ json: { id: demoId(18) } })
    await route.continue()
  })
  await page.goto('/?score=' + id)
  for (let attempt = 1; attempt <= 3; attempt++) {
    await expect(notice(page)).toContainText('Проверьте соединение')
    await expect(notice(page)).not.toContainText('снято')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(attempts).toBe(attempt)
    await retry(page).press('Enter')
  }
  const variants = page.getByRole('group', { name: 'Сложность аранжировки' })
  await expect(variants.getByRole('button', { name: 'Начальный' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL('/?score=' + id)
  expect(attempts).toBe(4)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL('/')
  await expect(notice(page)).toHaveCount(0)
})

test('Ссылка · возврат назад во время повтора сохраняет фильтры, поздний ответ не подменяет ноты', async ({
  page,
}) => {
  await allowLateScoreResponse(page, demoId(103))
  const path = '**/api/scores/' + demoId(103)
  await page.route(path, (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await page.goto('/?arranged=true&genre=horror')
  const title = 'В пещере горного короля'
  const open = page.getByRole('article').getByRole('button', { name: title, exact: true })
  await open.click()
  const levels = page.getByRole('group', { name: 'Сложность аранжировки' })
  await levels.getByRole('button', { name: 'Средний' }).click()
  await expect(retry(page)).toBeVisible()
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(path, async (route) => {
    await wait
    await route.continue()
  })
  const request = page.waitForRequest(path)
  const response = page.waitForResponse(path)
  await retry(page).click()
  await request
  await page.goBack()
  await expect(page).toHaveURL('/?arranged=true&genre=horror')
  await open.click()
  await expect(levels.getByRole('button', { name: 'Сложный' })).toHaveAttribute('aria-pressed', 'true')
  release()
  await (await response).finished()
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
  await expect(levels.getByRole('button', { name: 'Сложный' })).toHaveAttribute('aria-pressed', 'true')
  await expect(notice(page)).toHaveCount(0)
})

test('Ссылка · смена сессии и некорректный адрес не предлагают покупать или входить', async ({ page }) => {
  const id = demoId(1)
  await page.route('**/api/scores/' + id, (route) => route.fulfill({ status: 409, json: {} }))
  await page.goto('/?collection=dusk&score=' + id)
  await expect(notice(page)).toContainText('Аккаунт изменился')
  await notice(page).getByRole('button', { name: 'Закрыть сообщение о ссылке' }).click()
  await expect(page).toHaveURL('/?collection=dusk')
  await page.goto('/?score=bad%2Faddress')
  await expect(notice(page)).toContainText('попросите новую')
  await expect(notice(page).getByRole('button')).toHaveCount(1)
  await notice(page).getByRole('button').press('Escape')
  await expect(page).toHaveURL('/')
})
