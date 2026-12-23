import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

// Representative cross-browser smoke (Firefox, WebKit desktop, WebKit iPhone) on the same production-style demo build.
// WebKit here is Playwright's WebKit engine, not Safari itself and not a physical Apple device.
// Run: npx playwright test -c playwright.xbrowser.config.ts
export default defineConfig({
  ...base,
  outputDir: 'test-results/xbrowser',
  grep: [
    /rejects a wrong password/, /create, edit, complete with undo/, /all views render; events can be created/,
    /quick capture to inbox/, /redesigned Today/, /keyboard: capture opens/, /mobile navigation through the More sheet/,
    /every page: no horizontal overflow/, /themes and appearance/,
    /capture reads a line/, /plan my day/, /focus session/, /Today can be rearranged/, /search finds/, /goals and habits/, /pasted schedule/, /insights match/, /leaving a form/,
  ],
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1366, height: 860 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1366, height: 860 } } },
    { name: 'webkit-iphone', use: { ...devices['iPhone 13'] } },
  ],
})
