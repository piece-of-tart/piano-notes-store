import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import type { User } from '../src/shared'

export function operator(...args: ['sales', 'pause' | 'resume'] | ['grant', string, 'admin']) {
  const { STORAGE_BUCKET, DATABASE_URL } = process.env
  if (
    !STORAGE_BUCKET ||
    !/^qa[0-9]+$/.test(STORAGE_BUCKET) ||
    !DATABASE_URL?.endsWith('&search_path=' + STORAGE_BUCKET)
  ) {
    throw new Error('Команды оператора разрешены только в изолированном тесте make e2e')
  }
  const admin =
    process.env.PIANO_ADMIN_BIN || fileURLToPath(new URL('../../.local/bin/admin', import.meta.url))
  execFileSync(admin, args, { timeout: 5000 })
}

export async function signInAdmin(page: Page): Promise<User> {
  const data = { name: 'Алиса', email: randomUUID() + '@piano.test', password: randomUUID() }
  expect((await page.request.post('/api/register', { data })).ok()).toBe(true)
  expect((await page.request.get('/api/admin/users')).status()).toBe(403)
  operator('grant', data.email, 'admin')
  expect((await page.request.get('/api/admin/users')).status()).toBe(401)
  const login = await page.request.post('/api/login', { data })
  expect(login.ok()).toBe(true)
  const user: User = await login.json()
  expect(user.role).toBe('admin')
  return user
}
