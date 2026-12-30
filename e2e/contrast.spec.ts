// Text stands on a drawn, moving wall, so its contrast is measured on the pixels that are really behind it, at three times of the day.
// 4.5 to 1, or 3 to 1 for large text (WCAG 2.2, 1.4.3).
import { writeFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { expect, go, signIn, test } from './fixtures'

const THEMES = ['copper', 'sapphire', 'obsidian', 'violet', 'emerald', 'titanium', 'champagne', 'nacre'], LIGHT = ['titanium', 'champagne', 'nacre']
const TIMES = { morning: '2026-12-23T00:10:00Z', noon: '2026-12-23T05:20:00Z', night: '2026-12-23T12:40:00Z' }
const PAGES = ['#/today', '#/calendar', '#/calendar?view=month', '#/tasks', '#/study/00000000-0000-4000-9000-000000000101', '#/review', '#/focus', '#/settings', '#/money']

interface Run { text: string; color: string; alpha: number; need: number; box: [number, number, number, number] }
async function weak(page: Page) {
  // Every line of text on the screen: where it stands, its colour, how much it needs.
  const runs = await page.evaluate(() => {
    const all = new CSSStyleSheet(); all.replaceSync('*{pointer-events:auto!important}'); document.adoptedStyleSheets.push(all)
    const out: Run[] = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement!, text = n.nodeValue!.trim()
      if (!text || el.closest('.vh, script, [disabled], [aria-disabled=true]')) continue
      const s = getComputedStyle(el), size = parseFloat(s.fontSize)
      if (s.visibility !== 'visible' || !el.checkVisibility({ opacityProperty: true })) continue
      let alpha = 1; for (let e: Element | null = el; e; e = e.parentElement) alpha *= Number(getComputedStyle(e).opacity)
      const range = document.createRange(); range.selectNodeContents(n)
      const clips: DOMRect[] = []; for (let e: Element | null = el; e; e = e.parentElement) if (getComputedStyle(e).overflow !== 'visible') clips.push(e.getBoundingClientRect())
      for (const r of range.getClientRects()) {
        const [x, y, w, h] = [r.left, r.top, r.width, r.height].map(Math.round)
        if (clips.some(c => y + 2 < c.top || y + h - 2 > c.bottom)) continue // a line that is cut off is not read
        if (w < 3 || h < 6 || x < 0 || y < 0 || x + w > innerWidth || y + h > innerHeight) continue
        const top = document.elementFromPoint(x + w / 2, y + h / 2)
        if (!top || !(top.contains(el) || el.contains(top))) continue // something lies over it
        out.push({ text: text.slice(0, 40), color: s.color, alpha, need: size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5, box: [x, y, w, h] })
      }
    }
    const hide = new CSSStyleSheet(); hide.replaceSync('*{color:transparent!important;text-decoration-color:transparent!important;caret-color:transparent!important;transition:none!important}'); document.adoptedStyleSheets.push(hide)
    return out
  })
  const seen = await page.screenshot({ scale: 'css' }), shot = seen.toString('base64')
  return { seen, ...await page.evaluate(async ({ runs, shot }) => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.slice(0, -2)
    const img = new Image(); img.src = `data:image/png;base64,${shot}`; await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d', { willReadFrequently: true })!; c.drawImage(img, 0, 0)
    const dot = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!
    const lin = (v: number) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, lum = (r: number, g: number, b: number) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b)
    const bad: string[] = []; let least = 99
    for (const t of runs) {
      dot.clearRect(0, 0, 1, 1); dot.fillStyle = t.color; dot.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data, k = a / 255 * t.alpha, px = c.getImageData(...t.box).data, seen: number[] = []
      for (let i = 0; i < px.length; i += 12) {
        const [R, G, B] = [px[i], px[i + 1], px[i + 2]], f = lum(r * k + R * (1 - k), g * k + G * (1 - k), b * k + B * (1 - k)), back = lum(R, G, B)
        seen.push((Math.max(f, back) + .05) / (Math.min(f, back) + .05))
      }
      const at = seen.sort((x, y) => x - y)[Math.floor(seen.length * .03)] // a hairline or a dot inside the box is not what the text stands on
      least = Math.min(least, at / t.need)
      if (at < t.need) bad.push(`“${t.text}” ${at.toFixed(2)} of ${t.need}`)
    }
    return { bad, count: runs.length, least }
  }, { runs, shot }) }
}

for (const theme of THEMES) for (const [when, time] of Object.entries(TIMES)) test(`text is readable on the light: ${theme}, ${when}`, async ({ app: page, browserName }) => {
  test.skip(browserName === 'webkit', 'the picture is taken in Chromium; the colours are the same')
  test.setTimeout(90_000)
  await page.clock.install({ time: new Date(time) })
  await page.addInitScript(([t, s]) => { localStorage.setItem(s === 'dark' ? 'lifeos.night' : 'lifeos.day', t); localStorage.setItem('lifeos.appearance', s) }, [theme, LIGHT.includes(theme) ? 'light' : 'dark'])
  await signIn(page)
  const found: string[] = []; let least = 99
  for (const r of PAGES) {
    await go(page, r)
    await page.clock.runFor(1500) // the page slides in and the wall is drawn for it
    await page.waitForTimeout(500)
    const { bad, count, least: l, seen } = await weak(page)
    if (bad.length) await writeFile(test.info().outputPath(`${r.replace(/\W+/g, '-')}.png`), seen) // what was measured, without the words
    expect(count, `${r} shows text`).toBeGreaterThan(3)
    least = Math.min(least, l)
    found.push(...bad.map(b => `${r} ${b}`))
  }
  test.info().annotations.push({ type: 'weakest text, as a share of what it needs', description: least.toFixed(2) })
  expect(found).toEqual([])
})
