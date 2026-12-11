// Screenshots of the running demo app (memory backend, synthetic data) for visual review.
// Usage: start `VITE_DATA_BACKEND=memory npx vite --port 5176`, then
//   node scripts/shots.mjs <outDir> [route ...]      e.g. node scripts/shots.mjs ../shots today tasks
// Captures desktop 1440x900 (dark + light), compact 1024x768 (dark) and mobile 390x844 (dark + light) per route.
import { chromium, devices } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const [out = 'shots', ...routes] = process.argv.slice(2)
const base = process.env.LIFEOS_URL ?? 'http://localhost:5176/lifeos/'
const views = [
  ['desktop-dark', { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }],
  ['desktop-light', { viewport: { width: 1440, height: 900 }, colorScheme: 'light' }],
  ['compact-dark', { viewport: { width: 1024, height: 768 }, colorScheme: 'dark' }],
  ['mobile-dark', { ...devices['iPhone 13'], colorScheme: 'dark' }],
  ['mobile-light', { ...devices['iPhone 13'], colorScheme: 'light' }],
]
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
for (const [name, opts] of views) {
  const ctx = await browser.newContext({ ...opts, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  await page.goto(base)
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.locator('#main h1').waitFor()
  for (const r of routes.length ? routes : ['today']) {
    await page.goto(`${base}#/${r}`)
    await page.locator('#main h1, #main h2').first().waitFor()
    await page.waitForTimeout(400)
    const file = `${out}/${r.replace(/\W+/g, '_')}-${name}.png`
    await page.screenshot({ path: file, fullPage: true, animations: 'disabled' })
    console.log('wrote', file)
  }
  await ctx.close()
}
await browser.close()
