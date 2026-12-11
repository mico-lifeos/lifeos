// Renders the LifeOS icon (original artwork, defined below) to PNG sizes with Playwright's Chromium.
// Usage: node scripts/make-icons.mjs
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const svg = (size, { maskable = false, radius = 0.225 } = {}) => {
  const r = maskable ? 0 : size * radius
  const s = maskable ? size * 0.62 : size * 0.78 // inner artwork scale (maskable keeps the 80% safe zone)
  const o = (size - s) / 2
  const ring = s * 0.36, stroke = s * 0.1
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2c2c30"/><stop offset="1" stop-color="#0d0d0f"/></linearGradient></defs>
  <rect width="${size}" height="${size}" rx="${r}" fill="url(#g)"/>
  <g transform="translate(${o} ${o})">
    <circle cx="${s / 2}" cy="${s / 2}" r="${ring}" fill="none" stroke="#f5f5f7" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${2 * Math.PI * ring * 0.78} ${2 * Math.PI * ring}" transform="rotate(-50 ${s / 2} ${s / 2})"/>
    <circle cx="${s / 2 + ring * Math.cos(-50 * Math.PI / 180)}" cy="${s / 2 + ring * Math.sin(-50 * Math.PI / 180)}" r="${stroke * 0.62}" fill="#3b8cff"/>
  </g></svg>`
}

const out = 'public/icons'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage()
for (const [name, size, opts] of [['icon-192.png', 192, {}], ['icon-512.png', 512, {}], ['icon-maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, { maskable: true }]]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(size, opts)}</body></html>`)
  await page.locator('svg').screenshot({ path: `${out}/${name}`, omitBackground: true })
  console.log('wrote', `${out}/${name}`)
}
await browser.close()
