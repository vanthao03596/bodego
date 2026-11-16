import { defineConfig, devices } from '@playwright/test'

const PORT = 4173

/*
 * Browser tests, against a production build that answers from the mock API.
 * The mock's data lives in the page, so every test starts from the same seed
 * and tests can run in parallel. `pnpm test:e2e` builds and serves the app
 * itself; run `pnpm exec playwright install chromium` once first.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `vite build --outDir dist-e2e && vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
    env: { VITE_API_MOCK: 'true' },
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
})
