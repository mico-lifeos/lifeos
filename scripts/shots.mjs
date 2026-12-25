// Screenshots of the running demo app (memory backend, synthetic data) for visual review. Also prints page errors and sideways overflow.
// Usage: start `VITE_DATA_BACKEND=memory npx vite --port 5176`, then
//   node scripts/shots.mjs <outDir> [route ...]           e.g. node scripts/shots.mjs ../shots today ahead
// Env: LIFEOS_THEMES=copper,sapphire,obsidian,violet,emerald,titanium,champagne,nacre (default copper,titanium), LIFEOS_TIME=HH:MM (default 09:40),
//      LIFEOS_VIEWS=desktop,compact,mobile,small,land (default desktop,mobile), LIFEOS_FULL=0 for viewport-only shots,
//      LIFEOS_CLICK=<text of a button to press first>.
import { chromium, devices } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const [out = 'shots', ...args] = process.argv.slice(2)
const routes = args.length ? args : ['today']
const base = process.env.LIFEOS_URL ?? 'http://localhost:5176/lifeos/'
const list = (k, d) => (process.env[k] ?? d).split(',').filter(Boolean)
const VIEWS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  wide: { viewport: { width: 1920, height: 1080 } },
  compact: { viewport: { width: 1024, height: 768 } },
  mobile: { ...devices['iPhone 13'] },
  small: { ...devices['iPhone 13'], viewport: { width: 320, height: 568 } },
  land: { ...devices['iPhone 13'], viewport: { width: 750, height: 342 } },
}
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())
const at = new Date(`${day}T${process.env.LIFEOS_TIME ?? '09:40'}:00+08:00`)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const jobs = list('LIFEOS_VIEWS', 'desktop,mobile').flatMap(v => list('LIFEOS_THEMES', 'copper,titanium').map(t => [v, t, /titanium|champagne|nacre/.test(t) ? 'light' : 'dark']))
await Promise.all(jobs.map(async ([view, theme, scheme]) => {
  const ctx = await browser.newContext({ ...VIEWS[view], reducedMotion: 'reduce', timezoneId: 'Asia/Manila' })
  await ctx.addInitScript(([t, s]) => { localStorage.setItem(s === 'dark' ? 'lifeos.night' : 'lifeos.day', t); localStorage.setItem('lifeos.appearance', s) }, [theme, scheme])
  const page = await ctx.newPage()
  const tag = `${theme}-${view}`
  page.on('console', m => m.type() === 'error' && console.log('ERROR', tag, m.text().slice(0, 300)))
  page.on('pageerror', e => console.log('PAGEERROR', tag, e.message.slice(0, 300)))
  await page.clock.install({ time: at })
  await page.goto(base)
  await page.getByLabel('Email').fill('demo@example.test')
  await page.getByLabel('Password').fill('demo-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.locator('#main h1').waitFor()
  for (const r of routes) {
    await page.evaluate(h => { location.hash = h }, `#/${r}`)
    await page.locator('#main h1').waitFor()
    if (process.env.LIFEOS_CLICK) await page.getByRole('button', { name: process.env.LIFEOS_CLICK }).first().click()
    await page.waitForTimeout(250)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    const file = `${out}/${r.replace(/\W+/g, '_')}-${tag}.png`
    await page.screenshot({ path: file, fullPage: process.env.LIFEOS_FULL !== '0', animations: 'disabled' })
    console.log(wide > 0 ? `OVERFLOW ${wide}px` : 'ok', file)
  }
  await ctx.close()
}))
await browser.close()
