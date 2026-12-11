// External production checks for the deployed site. Anonymous and non-mutating: reads public files, and makes
// anonymous Supabase requests that must be refused. Never signs in, never writes data.
// Usage: node scripts/prod-check.mjs [https://mico-lifeos.github.io/lifeos/]
import { chromium, webkit } from '@playwright/test'

const BASE = process.argv[2] ?? 'https://mico-lifeos.github.io/lifeos/'
const PROD_REF = 'gvzqezahkgatwqtageea', DEV_REF = 'hrnybvfhjdoswpcpgumm'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`) }
const get = async (u, init) => { const r = await fetch(u, { redirect: 'follow', ...init }); return { status: r.status, text: await r.text(), headers: r.headers } }

// ---------------------------------------------------------------- static files
const index = await get(BASE)
check('index.html 200', index.status === 200)
const csp = index.text.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? ''
check('CSP present', !!csp)
check('CSP connect-src = production project only', csp.includes(`${PROD_REF}.supabase.co`) && !csp.includes(DEV_REF))
check('CSP style-src/font-src self', /style-src 'self'/.test(csp) && /font-src 'self'/.test(csp))
const assets = [...index.text.matchAll(/(?:src|href)="\.?\/?(?:lifeos\/)?(assets\/[^"]+)"/g)].map(m => new URL(m[1], BASE).href)
check('index references built assets', assets.length >= 2, `${assets.length}`)
const files = { 'index.html': index.text }
for (const a of assets) { const r = await get(a); files[a.split('/').pop()] = r.text; check(`asset 200: ${a.split('/').pop()}`, r.status === 200) }
// lazy chunks and fonts referenced from the entry bundle / stylesheet
const more = new Set()
for (const t of Object.values(files)) for (const m of t.matchAll(/(?:\.\/|\/lifeos\/assets\/|assets\/)([\w.-]+\.(?:js|css|woff2))/g)) more.add(new URL(`assets/${m[1]}`, BASE).href)
let fontOk = 0, chunkOk = 0
for (const u of more) { if (files[u.split('/').pop()]) continue; const r = await get(u); files[u.split('/').pop()] = r.text; if (r.status === 200) u.endsWith('.woff2') ? fontOk++ : chunkOk++; else check(`asset 200: ${u}`, false) }
check('lazy chunks served', chunkOk >= 5, `${chunkOk}`)
check('Geist font files served', fontOk >= 1, `${fontOk}`)
const sw = await get(new URL('sw.js', BASE).href); files['sw.js'] = sw.text
check('service worker 200 and stamped', sw.status === 200 && !sw.text.includes('__BUILD_ID__'), sw.text.match(/0\.1\.0-[a-z0-9]+/)?.[0] ?? '')
const man = await get(new URL('manifest.webmanifest', BASE).href)
const mj = JSON.parse(man.text)
check('manifest 200, Aurora colours', man.status === 200 && mj.theme_color === '#05070d' && mj.background_color === '#05070d')
for (const i of mj.icons) check(`icon 200: ${i.src}`, (await fetch(new URL(i.src, BASE))).status === 200)
check('404.html served (SPA fallback)', (await fetch(new URL('404.html', BASE))).status === 200)
const all = Object.entries(files)
const bad = all.filter(([, t]) => /sb_secret_[A-Za-z0-9]{8,}|service_role|memoryBackend|demo-password|LIFEOS_LIVE|[A-Z]:\\Users\\/.test(t) || t.includes(DEV_REF))
check('no secrets, dev ref, demo backend or local paths in deployed files', bad.length === 0, `${all.length} files${bad.length ? '; ' + bad.map(b => b[0]).join(',') : ''}`)

// ---------------------------------------------------------------- anonymous Supabase must be refused
const bundle = Object.values(files).join('\n')
const url = `https://${PROD_REF}.supabase.co`
const key = bundle.match(/sb_publishable_[A-Za-z0-9_-]{10,}/)?.[0]
check('publishable key present in bundle (expected, public)', !!key)
const H = { apikey: key, Authorization: `Bearer ${key}` }
for (const t of ['tasks', 'events', 'subjects', 'user_settings', 'inbox_items']) {
  const r = await get(`${url}/rest/v1/${t}?select=user_id&limit=1`, { headers: H }) // user_id exists on every table
  check(`anon read refused: ${t}`, r.status === 401 || r.status === 403 || (r.status === 200 && r.text === '[]') ? r.status !== 200 : false, `${r.status}`)
}
const ins = await get(`${url}/rest/v1/tasks`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ title: 'x' }) })
check('anon insert refused', ins.status === 401 || ins.status === 403, `${ins.status}`)
const rpc = await get(`${url}/rest/v1/rpc/complete_task`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: '{}' })
check('anon RPC refused', [401, 403, 404].includes(rpc.status), `${rpc.status}`)
const priv = await get(`${url}/rest/v1/app_owner?select=user_id`, { headers: { ...H, 'Accept-Profile': 'private' } })
check('private schema not exposed', priv.status === 406 || priv.status === 404 || priv.status === 401, `${priv.status}`)
const su = await get(`${url}/auth/v1/signup`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'probe@example.test', password: 'probe-password-123456' }) })
check('public registration disabled', su.status === 422 && /signup_disabled|Signups not allowed/i.test(su.text), `${su.status}`)

// ---------------------------------------------------------------- browsers
const THEMES = ['aurora', 'glacier', 'nebula', 'emerald', 'eclipse', 'ember', 'obsidian']
const PRIMARY = { dark: { aurora: '#5085ff', glacier: '#38bdf8', nebula: '#8b5cf6', emerald: '#10b981', eclipse: '#d946ef', ember: '#f59e0b', obsidian: '#d4d4d8' } }
for (const [name, type] of [['chromium', chromium], ['webkit', webkit]]) {
  const b = await type.launch()
  const ctx = await b.newContext({ viewport: { width: 1366, height: 860 }, colorScheme: 'light' })
  const page = await ctx.newPage()
  const errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(BASE)
  await page.getByLabel('Email').waitFor()
  check(`${name}: sign-in screen renders`, await page.getByRole('button', { name: 'Sign in' }).isVisible())
  const l0 = await page.evaluate(() => ({ ...document.documentElement.dataset }))
  check(`${name}: default Aurora dark (OS light, nothing stored)`, l0.palette === 'aurora' && l0.scheme === 'dark')
  await page.evaluate(() => document.fonts.ready)
  check(`${name}: Geist font loaded`, await page.evaluate(() => document.fonts.check('16px "Geist Variable"') && [...document.fonts].some(f => f.family.includes('Geist') && f.status === 'loaded')))
  let themesOk = 0
  for (const t of THEMES) for (const s of ['dark', 'light']) {
    await page.evaluate(([a, c]) => { localStorage.setItem('lifeos.theme', a); localStorage.setItem('lifeos.appearance', c) }, [t, s])
    await page.reload(); await page.getByLabel('Email').waitFor()
    const l = await page.evaluate(() => ({ ...document.documentElement.dataset, p: document.documentElement.style.getPropertyValue('--primary'), meta: document.querySelector('meta[name="theme-color"]').content }))
    if (l.palette === t && l.scheme === s && (s === 'light' || l.p === PRIMARY.dark[t]) && l.meta.startsWith('#')) themesOk++
  }
  check(`${name}: 7 themes x Dark/Light apply and persist across reload`, themesOk === 14, `${themesOk}/14`)
  await page.evaluate(() => { localStorage.setItem('lifeos.theme', 'ember'); localStorage.setItem('lifeos.appearance', 'system') })
  await page.emulateMedia({ colorScheme: 'dark' }); await page.reload(); await page.getByLabel('Email').waitFor()
  const sysDark = await page.evaluate(() => document.documentElement.dataset.scheme)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.waitForTimeout(200)
  const sysLight = await page.evaluate(() => document.documentElement.dataset.scheme)
  check(`${name}: System follows the device (dark -> light live)`, sysDark === 'dark' && sysLight === 'light')
  const swState = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: r.scope, active: !!r.active } })
  check(`${name}: service worker active, scope /lifeos/`, swState.active && swState.scope.endsWith('/lifeos/'), swState.scope)
  if (name === 'chromium') {
    const keys = await page.evaluate(() => Object.keys(localStorage))
    check('localStorage holds only look preferences', keys.every(k => /^lifeos\.(appearance|theme|motion|background|density|sidebarCollapsed)$/.test(k)), keys.join(','))
    await page.waitForTimeout(1500)
    await ctx.setOffline(true)
    await page.reload().catch(() => {})
    const offlineOk = await page.getByLabel('Email').isVisible().catch(() => false)
    check('offline: installed shell still loads (service worker cache)', offlineOk)
    await ctx.setOffline(false)
  }
  check(`${name}: no console errors`, errors.filter(e => !/Failed to load resource|net::ERR_INTERNET_DISCONNECTED|offline/i.test(e)).length === 0, errors.slice(0, 2).join(' | '))
  // after the console check: Playwright's WebKit screenshot injects a style our CSP refuses (tool artifact)
  await page.screenshot({ path: `test-results/prod-${name}-ember-system.png` })
  await b.close()
}

const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length ? 1 : 0)
