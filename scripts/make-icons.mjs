// Draws the LifeOS icon with the app's own light: a day seen as a window, open where it is free, and its light on poured copper.
// Usage: node scripts/make-icons.mjs [outDir]   (needs a graphics card; Chromium of Playwright)
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'

const N = 1024, out = process.argv[2] ?? 'public/icons'
const js = f => stripTypeScriptTypes(readFileSync(new URL(`../src/light/${f}`, import.meta.url), 'utf8')).replace(/from '\.\/(\w+)'/g, "from './$1.js'")
const html = `<!doctype html><meta charset="utf-8"><canvas id="c"></canvas><script type="module">
import { Wall, still } from './engine.js'
const N = ${N}, H = N / 2, wall = Wall.on(document.getElementById('c')); wall.level = 0
const sheet = () => { const c = document.createElement('canvas'); c.width = c.height = N; return [c, c.getContext('2d')] }
/** \`round\`: corners cut away, for places that show the picture as it is. \`fit\`: drawn smaller, for places that cut the corners themselves. */
window.icon = (size, round, fit) => {
  const at = v => N / 2 + (v - .5) * fit * N, x0 = at(.63), x1 = at(.83), top = at(.14), end = at(.86)
  const free = [[.14, .36], [.47, .67], [.735, .86]].map(p => p.map(at)), tan = .42
  const scene = still({ windows: [[x0 / 2, top / 2, end / 2, 1]], slats: [], open: [['all', [-9, -9, N, N, .9, 0]]], tan, reach: N, hour: .35 }, 60)
  for (let i = 0; i < 2; i++) wall.draw({ theme: 'copper', dark: true, limit: 1, late: [1, .62, .36] }, scene, [H, H], 2)
  const [metal, m] = sheet(); m.drawImage(wall.canvas, 0, 0, N, N) // in the same moment: the picture is gone afterwards
  const [c, g] = sheet()
  if (round) { g.beginPath(); g.roundRect(0, 0, N, N, N * .225); g.clip() }
  g.drawImage(metal, 0, 0); g.fillStyle = 'rgba(18,7,3,.80)'; g.fillRect(0, 0, N, N) // the wall in the dark
  const [beam, b] = sheet(); b.beginPath() // and the same metal where the light reaches it
  for (const [y0, y1] of free) { b.moveTo(x0, y0); b.lineTo(x0, y1); b.lineTo(-9, y1 + (x0 + 9) * tan); b.lineTo(-9, y0 + (x0 + 9) * tan); b.closePath() }
  b.save(); b.clip(); b.drawImage(metal, 0, 0); b.globalCompositeOperation = 'color-dodge'; b.fillStyle = '#7d4020'; b.fillRect(0, 0, N, N); b.globalCompositeOperation = 'screen'; b.fillStyle = '#8f3d17'; b.fillRect(0, 0, N, N); b.restore()
  b.globalCompositeOperation = 'destination-in'; const fade = b.createLinearGradient(x0, 0, 0, 0); fade.addColorStop(0, '#000'); fade.addColorStop(.5, 'rgba(0,0,0,.8)'); fade.addColorStop(1, 'rgba(0,0,0,.12)'); b.fillStyle = fade; b.fillRect(0, 0, N, N)
  g.drawImage(beam, 0, 0)
  const day = g.createLinearGradient(0, top, 0, end); day.addColorStop(0, '#fff4e6'); day.addColorStop(.6, '#ffc48f'); day.addColorStop(1, '#ff8f45'); g.fillStyle = day
  g.shadowColor = 'rgba(255,150,80,.55)'; g.shadowBlur = N * .05
  for (const [y0, y1] of free) { g.beginPath(); g.roundRect(x0, y0, x1 - x0, y1 - y0, N * .01); g.fill() }
  const s = document.createElement('canvas'); s.width = s.height = size; const k = s.getContext('2d'); k.imageSmoothingQuality = 'high'; k.drawImage(c, 0, 0, size, size)
  return s.toDataURL('image/png').split(',')[1]
}
window.ready = true
</script>`
const srv = createServer((q, r) => { const f = q.url.slice(1); r.setHeader('content-type', f ? 'text/javascript' : 'text/html'); try { r.end(f ? js(f.replace('.js', '.ts')) : html) } catch { r.statusCode = 404; r.end() } })
await new Promise(ok => srv.listen(0, ok))
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] }), p = await b.newPage({ viewport: { width: N, height: N } })
p.on('pageerror', e => console.log('ERROR', e.message))
await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.ready, null, { timeout: 15_000 })
mkdirSync(out, { recursive: true })
for (const [name, size, round, fit] of [['icon-64.png', 64, true, 1], ['icon-192.png', 192, true, 1], ['icon-512.png', 512, true, 1], ['icon-maskable-512.png', 512, false, .8], ['apple-touch-icon.png', 180, false, .92]]) writeFileSync(`${out}/${name}`, Buffer.from(await p.evaluate(a => window.icon(...a), [size, round, fit]), 'base64'))
console.log('wrote 5 icons to', out)
await b.close(); srv.close()
