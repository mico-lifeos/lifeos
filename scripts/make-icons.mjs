// Renders the LifeOS icon (original artwork, defined below) to PNG sizes with Playwright's Chromium.
// Usage: node scripts/make-icons.mjs
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const svg = (size, { maskable = false, radius = 0.225 } = {}) => {
  const r = maskable ? 0 : size * radius
  const s = maskable ? size * 0.62 : size * 0.78 // inner artwork scale (maskable keeps the 80% safe zone)
  const o = (size - s) / 2
  const ring = s * 0.36, stroke = s * 0.1
  // Aurora mark: midnight tile with a soft blue light, a cyan-blue-violet arc, and a warm point of light at its open end.
  const end = -50 * Math.PI / 180
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <radialGradient id="bg" cx="0.2" cy="0.1" r="1.2"><stop offset="0" stop-color="#1d2b4d"/><stop offset="0.65" stop-color="#0a0f1c"/><stop offset="1" stop-color="#05070d"/></radialGradient>
    <linearGradient id="arc" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#50c8ff"/><stop offset="0.5" stop-color="#5085ff"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient>
    <radialGradient id="warm"><stop offset="0" stop-color="#ffd2a8"/><stop offset="0.5" stop-color="#f5a86a"/><stop offset="1" stop-color="#f5a86a" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${size}" height="${size}" rx="${r}" fill="url(#bg)"/>
  <g transform="translate(${o} ${o})">
    <circle cx="${s / 2}" cy="${s / 2}" r="${ring}" fill="none" stroke="url(#arc)" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${2 * Math.PI * ring * 0.78} ${2 * Math.PI * ring}" transform="rotate(-50 ${s / 2} ${s / 2})"/>
    <circle cx="${s / 2 + ring * Math.cos(end)}" cy="${s / 2 + ring * Math.sin(end)}" r="${stroke * 1.3}" fill="url(#warm)"/>
    <circle cx="${s / 2 + ring * Math.cos(end)}" cy="${s / 2 + ring * Math.sin(end)}" r="${stroke * 0.5}" fill="#f5a86a"/>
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
