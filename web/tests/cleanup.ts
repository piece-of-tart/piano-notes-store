import { test as base, type APIRequestContext } from '@playwright/test'

type Credentials = { email: string; password: string }
type Cleanup = (request: APIRequestContext) => Promise<void>
type Register = (account: Credentials, cleanup: Cleanup) => void

export const moderator = { email: 'moderator@piano.test', password: 'piano-demo' }
export const cleanupOptions = { failOnStatusCode: true, timeout: 5000 }

// Each scenario exercises its normal cleanup through the UI. On failure,
// use a fresh API session even if the page timed out or switched roles.
export const test = base.extend<{ onFailure: Register }>({
  onFailure: async ({ request }, provide, info) => {
    let recover: (() => Promise<void>) | undefined
    try {
      await provide(({ email, password }, cleanup) => {
        recover = async () => {
          await request.post('/api/login', { ...cleanupOptions, data: { email, password } })
          await cleanup(request)
        }
      })
    } finally {
      if (recover && info.status !== info.expectedStatus) {
        try {
          const { STORAGE_BUCKET, DATABASE_URL, PIANO_TEST_URL } = process.env
          if (
            !/^qa[0-9]+$/.test(STORAGE_BUCKET ?? '') ||
            !DATABASE_URL?.endsWith('&search_path=' + STORAGE_BUCKET) ||
            !/^http:\/\/127\.0\.0\.1:\d+$/.test(PIANO_TEST_URL ?? '')
          ) {
            throw new Error('Очистка доступна только в песочнице make e2e')
          }
          await recover()
        } catch (error) {
          // Keep the original assertion and omit request headers from the log.
          const message = String(error).split('\n')[0]
          info.annotations.push({ type: 'cleanup-error', description: message })
          console.error('Ошибка очистки:', info.title, message)
        }
      }
    }
  },
})
