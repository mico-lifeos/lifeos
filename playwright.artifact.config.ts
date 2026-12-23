import { defineConfig, devices } from '@playwright/test'

// The artifact build, inside a sandboxed cross-origin frame, with a stand-in for Claude's runtime (e2e/artifact/runtime.ts).
export default defineConfig({
  testDir: 'e2e/artifact',
  outputDir: 'test-results/artifact',
  timeout: 40_000,
  expect: { timeout: 7_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 6,
  use: { timezoneId: 'Asia/Manila', locale: 'en-PH', trace: 'retain-on-failure' },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } }, { name: 'phone', use: { ...devices['Pixel 7'] } }],
  webServer: { command: 'npx vite build --mode artifact && node e2e/artifact/server.mjs', url: 'http://localhost:4187/', reuseExistingServer: false },
})
