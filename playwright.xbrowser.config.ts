import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

// The whole browser suite in other engines (Firefox, WebKit desktop, WebKit iPhone) on the same production-style demo build.
// WebKit here is Playwright's WebKit engine, not Safari itself and not a physical Apple device.
// Run: npx playwright test -c playwright.xbrowser.config.ts
export default defineConfig({
  ...base,
  outputDir: 'test-results/xbrowser',
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1366, height: 860 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1366, height: 860 } } },
    { name: 'webkit-iphone', use: { ...devices['iPhone 13'] } },
  ],
})
