// Live UI tests: the real app (Supabase backend) against the lifeos-dev project, desktop Chromium only.
// Needs .env.local (lifeos-dev URL + publishable key) and the .env.live variables loaded in the shell.
import { defineConfig, devices } from '@playwright/test'

if (process.env.LIFEOS_LIVE !== 'dev') throw new Error('Set LIFEOS_LIVE=dev (lifeos-dev only) to run live UI tests.')

export default defineConfig({
  testDir: 'e2e-live',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5176/lifeos/', timezoneId: 'Asia/Manila', trace: 'retain-on-failure', ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } },
  webServer: {
    // LIFEOS_LIVE_SERVER=preview tests the production build (minified, CSP, service worker) instead of the dev server.
    command: process.env.LIFEOS_LIVE_SERVER === 'preview'
      ? 'npx vite build && npx vite preview --port 5176 --strictPort'
      : 'npx vite --port 5176 --strictPort',
    url: 'http://localhost:5176/lifeos/',
    reuseExistingServer: false,
    timeout: 120_000,
    env: { VITE_DATA_BACKEND: '' },
  },
})
