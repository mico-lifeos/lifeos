// Renders the LifeOS icon (original artwork, defined below) to PNG sizes with Playwright's Chromium.
// Usage: node scripts/make-icons.mjs
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const svg = (size, { maskable = false, radius = 0.225 } = {}) => {
  // Asphalt with a yellow line, and a white block set on each side: fixed on the left, open on the right.
  const r = maskable ? 0 : size * radius, u = (maskable ? size * 0.62 : size * 0.72) / 12, x = n => size / 2 + n * u
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${r}" fill="#24282a"/>
  <rect x="${x(-0.6)}" y="0" width="${1.2 * u}" height="${size}" fill="#ffc21a"/>
  <rect x="${x(-6)}" y="${x(-3)}" width="${4 * u}" height="${6 * u}" fill="#f1f2ee"/>
  <rect x="${x(2.35)}" y="${x(-2.65)}" width="${3.3 * u}" height="${5.3 * u}" fill="none" stroke="#f1f2ee" stroke-width="${0.7 * u}"/>
</svg>`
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
