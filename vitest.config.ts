import { defineConfig } from 'vitest/config'

// Unit tests only. They need none of the app's Vite plugins, so this config
// stands alone instead of extending `vite.config.js`. Browser tests are in
// `e2e/` and run with Playwright.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Requests go through `fetch`, which each test stubs (`src/test/api-stub.ts`),
    // rather than through the mock API with its simulated latency.
    env: { VITE_API_MOCK: 'false', VITE_API_URL: 'http://api.test' },
    restoreMocks: true,
    unstubGlobals: true,
  },
})
