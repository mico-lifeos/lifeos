import { describe, expect, it } from 'vitest'
import { THEMES, THEME_IDS, themeVars, type ThemeBase } from './themes'

// WCAG 2.x relative luminance and contrast.
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const lum = (h: string) => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
/** fg at alpha over bg, as hex (approximates translucent tints and cards). */
const over = (fg: string, alpha: number, bg: string) => '#' + rgb(fg).map((c, i) => Math.round(c * alpha + rgb(bg)[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')

// Semantic tones are theme-independent per scheme (tokens.css); they must stay readable on every theme's surfaces and tints.
const TONES = {
  dark: ['#f87171', '#f5a86a', '#f2b65b', '#43d6a3', '#4fd1c5', '#7ea6ff', '#9aa5ff', '#b79bff', '#f58ac0', '#8b97ae'],
  light: ['#b42318', '#a04a12', '#8a5a00', '#0f6e45', '#0c6a63', '#2f5bd8', '#4f46e5', '#6d3fd9', '#a8295e'],
}

describe('theme registry', () => {
  it('self-check of the contrast formula', () => expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 1))

  for (const id of THEME_IDS) for (const scheme of ['dark', 'light'] as const) {
    const t: ThemeBase = THEMES[id][scheme]
    // translucent card over the canvas (78-80 % surface), the most common text background
    const card = over(t.surface, scheme === 'dark' ? 0.78 : 0.8, t.bg)
    const grounds = { bg: t.bg, bg2: t.bg2, surface: t.surface, surface2: t.surface2, card }

    it(`${id}/${scheme}: text and accent >= 4.5:1 on every surface`, () => {
      const bad: string[] = []
      for (const [g, bgc] of Object.entries(grounds)) for (const [k, fg] of Object.entries({ ink: t.ink, ink2: t.ink2, ink3: t.ink3, accent: t.accent })) {
        const r = contrast(fg, bgc)
        if (r < 4.5) bad.push(`${k} on ${g}: ${r.toFixed(2)}`)
      }
      expect(bad).toEqual([])
    })
    it(`${id}/${scheme}: action text >= 4.5:1 across the whole gradient`, () => {
      for (const f of [t.fill1, t.fill2, over(t.fill1, 0.5, t.fill2)]) expect(contrast(t.onFill, f)).toBeGreaterThanOrEqual(4.5)
    })
    it(`${id}/${scheme}: semantic tones >= 4.5:1 on surfaces and on their own tint`, () => {
      const bad: string[] = []
      for (const tone of TONES[scheme]) for (const [g, bgc] of Object.entries({ surface2: t.surface2, card, tint: over(tone, scheme === 'dark' ? 0.16 : 0.1, card) })) {
        const r = contrast(tone, bgc)
        if (r < 4.5) bad.push(`${tone} on ${g}: ${r.toFixed(2)}`)
      }
      expect(bad).toEqual([])
    })
    it(`${id}/${scheme}: emits every variable`, () => {
      const v = themeVars(id, scheme)
      expect(Object.keys(v)).toHaveLength(20)
      for (const [k, val] of Object.entries(v)) expect(val, k).toMatch(/^(#[0-9a-f]{6}|\d+%)$/)
    })
  }
})
