// Lab performance comparison of production-style builds (`vite build --mode e2e`, memory backend, synthetic data).
// Usage: node scripts/perf.mjs <label>=<baseURL> [...]   e.g. node scripts/perf.mjs base=http://localhost:4177/lifeos/ new=http://localhost:4176/lifeos/
// Lab numbers only (Chromium, 4x CPU throttle, no network throttle): not field Core Web Vitals.
import { chromium } from '@playwright/test'

const RUNS = Number(process.env.RUNS ?? 5)
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
// GPU=1 uses the real graphics card (Windows); without it the light is drawn in software, the worst case.
const browser = await chromium.launch(process.env.GPU ? { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } : {})
const results = {}
for (const arg of process.argv.slice(2)) {
  const [label, url] = arg.split('=')
  const m = { fcp: [], lcpAuth: [], signInToToday: [], clsToday: [], heapMB: [], longTasks: [] }
  for (let i = 0; i < RUNS; i++) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } })
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await cdp.send('Performance.enable')
    await page.addInitScript(() => {
      window.__lcp = 0; window.__cls = 0; window.__long = 0
      new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lcp = e.startTime }).observe({ type: 'largest-contentful-paint', buffered: true })
      new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value }).observe({ type: 'layout-shift', buffered: true })
      new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long += e.duration }).observe({ type: 'longtask', buffered: true })
    })
    await page.goto(url)
    await page.getByLabel('Email').waitFor()
    await page.waitForTimeout(500)
    m.fcp.push(await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0))
    m.lcpAuth.push(await page.evaluate(() => window.__lcp))
    await page.getByLabel('Email').fill('demo@example.test')
    await page.getByLabel('Password').fill('demo-password')
    const t0 = Date.now()
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.locator('#main h1').waitFor()
    m.signInToToday.push(Date.now() - t0)
    await page.waitForTimeout(1500)
    m.clsToday.push(await page.evaluate(() => window.__cls))
    m.longTasks.push(await page.evaluate(() => window.__long))
    const perf = await cdp.send('Performance.getMetrics')
    m.heapMB.push(perf.metrics.find(x => x.name === 'JSHeapUsedSize').value / 1048576)
    // From one page to the next, until its headline stands there. The first visit loads the page's code.
    for (const [name, hash] of [['tasks', '/tasks'], ['calendar', '/calendar?view=week'], ['study', '/study'], ['review', '/review'], ['today', '/today']]) for (const turn of ['First', 'Again']) {
      const old = await page.evaluate(() => location.hash)
      ;(m[name + turn] ??= []).push(await page.evaluate(async h => {
        const t = performance.now(), before = document.querySelector('#main > *'); location.hash = h
        const done = await new Promise(ok => { const look = () => document.querySelector('#main > *') !== before && document.querySelector('#main h1') ? requestAnimationFrame(() => setTimeout(ok, 0, true)) : performance.now() - t > 5000 ? ok(false) : requestAnimationFrame(look); look() })
        return done ? performance.now() - t : NaN
      }, hash))
      await page.waitForTimeout(400); await page.evaluate(h => { location.hash = h }, old); await page.waitForTimeout(400)
    }
    await ctx.close()
  }
  results[label] = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(median(v).toFixed(k === 'clsToday' ? 4 : 1))]))
}
console.log(JSON.stringify(results, null, 2))
await browser.close()
