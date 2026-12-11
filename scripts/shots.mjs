// Screenshots of the running demo app (memory backend, synthetic data) for visual review.
// Usage: start `VITE_DATA_BACKEND=memory npx vite --port 5176`, then
//   node scripts/shots.mjs <outDir> [route ...]           e.g. node scripts/shots.mjs ../shots today tasks
// Env: LIFEOS_THEMES=aurora,glacier (default aurora), LIFEOS_SCHEMES=dark,light (default both),
//      LIFEOS_VIEWS=desktop,compact,mobile (default desktop,mobile), LIFEOS_FULL=0 for viewport-only shots.
import { chromium, devices } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const [out = 'shots', ...args] = process.argv.slice(2)
const routes = args.length ? args : ['today']
const base = process.env.LIFEOS_URL ?? 'http://localhost:5176/lifeos/'
const list = (k, d) => (process.env[k] ?? d).split(',').filter(Boolean)
const themes = list('LIFEOS_THEMES', 'aurora'), schemes = list('LIFEOS_SCHEMES', 'dark,light')
const VIEWS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  compact: { viewport: { width: 1024, height: 768 } },
  mobile: { ...devices['iPhone 13'] },
}
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
for (const view of list('LIFEOS_VIEWS', 'desktop,mobile')) {
  const ctx = await browser.newContext({ ...VIEWS[view], reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  await page.goto(base)
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.locator('#main h1').waitFor()
  for (const theme of themes) for (const scheme of schemes) {
    await page.evaluate(([t, s]) => { localStorage.setItem('lifeos.theme', t); localStorage.setItem('lifeos.appearance', s) }, [theme, scheme])
    for (const r of routes) {
      await page.goto(`${base}#/${r}`)
      await page.reload()
      await page.locator('#main h1, #main h2').first().waitFor()
      await page.waitForTimeout(300)
      const file = `${out}/${r.replace(/\W+/g, '_')}-${theme}-${scheme}-${view}.png`
      await page.screenshot({ path: file, fullPage: process.env.LIFEOS_FULL !== '0', animations: 'disabled' })
      console.log('wrote', file)
    }
  }
  await ctx.close()
}
await browser.close()
