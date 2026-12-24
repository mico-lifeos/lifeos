import { describe, expect, it } from 'vitest'
import { HUES, THEMES, THEME_IDS, themeVars } from './themes'

// WCAG 2.x relative luminance and contrast.
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const lum = (h: string) => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const low = (pairs: [string, string, string][], min: number) => pairs.map(([n, a, b]) => [n, contrast(a, b)] as const).filter(([, r]) => r < min).map(([n, r]) => `${n}: ${r.toFixed(2)}`)

describe('theme registry', () => {
  it('self-check of the contrast formula', () => expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 1))

  for (const id of THEME_IDS) for (const scheme of ['dark', 'light'] as const) {
    const t = THEMES[id][scheme]
    it(`${id}/${scheme}: all text is at least 4.5:1 where it is used`, () => {
      const grounds: [string, string][] = [['bg', t.bg], ['up', t.up]]
      expect(low([
        ...grounds.flatMap(([g, c]) => ([['ink', t.ink], ['ink2', t.ink2], ['over', t.over], ['go', t.go], ...Object.entries(HUES[scheme])] as [string, string][]).map(([n, v]): [string, string, string] => [`${n} on ${g}`, v, c])),
        ['on road', t.on, t.road], ['on2 road', t.on2, t.road], ['bar', t.onBar, t.bar], ['bar2', t.onBar2, t.bar], ['now', t.onNow, t.now], ['button', t.bg, t.ink], ['fixed block', t.road, t.on],
      ], 4.5)).toEqual([])
    })
    it(`${id}/${scheme}: marks that carry meaning are at least 3:1 against what is behind them`, () => {
      expect(low([['now on road', t.now, t.road], ['now on bar', t.now, t.bar], ['limit line', t.go, t.bg], ['overload', t.over, t.bg], ['work bar', t.ink, t.bg]], 3)).toEqual([])
    })
    it(`${id}/${scheme}: emits every variable as a colour`, () => {
      const v = themeVars(id, scheme)
      expect(v).toMatchObject({ '--ink-2': t.ink2, '--on-now': t.onNow, '--road-2': t.road2, '--on-bar-2': t.onBar2, '--blue': HUES[scheme].blue })
      for (const [k, c] of Object.entries(v)) { expect(k).toMatch(/^--[a-z]+(-[a-z0-9]+)*$/); expect(c, k).toMatch(/^#[0-9a-f]{6}$/) }
    })
  }
})
