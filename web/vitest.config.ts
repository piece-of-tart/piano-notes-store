import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    setupFiles: ['test-support/setup.ts'],
    fileParallelism: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.*', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'html', 'lcov'],
    },
    isolate: true,
    unstubGlobals: true,
    restoreMocks: true,
  },
})
