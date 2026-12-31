import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 60000,
  forbidOnly: true,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.PIANO_TEST_URL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    locale: 'ru-RU',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1366, height: 900 } } },
    {
      name: 'mobile',
      use: { browserName: 'chromium', isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } },
    },
  ],
})
