import { defineConfig, devices } from '@playwright/test'

// E2E runs against a production-style build (`--mode e2e`) using the in-memory demo backend with synthetic data.
// Live Supabase checks are in tests/live and run only when dev-project credentials are configured.
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/web', // each config cleans its own folder, so suites can run side by side
  testIgnore: 'artifact/**',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  retries: 0,
  workers: process.env.CI ? 2 : 9,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4176/lifeos/',
    timezoneId: 'Asia/Manila',
    locale: 'en-PH',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    // Safari's engine on the computer and on the phone. This is an emulation, not a real iPhone.
    { name: 'safari', use: { ...devices['Desktop Safari'], viewport: { width: 1366, height: 860 } } },
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
  ],
  webServer: {
    command: 'npx vite build --mode e2e --outDir dist-e2e && npx vite preview --mode e2e --outDir dist-e2e --port 4176 --strictPort',
    url: 'http://localhost:4176/lifeos/',
    reuseExistingServer: false,
    timeout: 120_000,
    env: { VITE_DATA_BACKEND: 'memory' },
  },
})
