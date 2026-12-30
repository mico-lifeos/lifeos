import { describe, expect, it } from 'vitest'
import { MATERIALS } from '../light/materials'
import { HUES, THEMES, THEME_IDS, contrast, luminance, themeVars, themesFor, wallLimit } from './themes'

const at = (a: string, b: string) => contrast(luminance(a), luminance(b))
const low = (pairs: [string, string, string][], min: number) => pairs.map(([n, a, b]) => [n, at(a, b)] as const).filter(([, r]) => r < min).map(([n, r]) => `${n}: ${r.toFixed(2)}`)

describe('theme registry', () => {
  it('self-check of the contrast formula', () => expect(at('#ffffff', '#000000')).toBeCloseTo(21, 1))
  it('has a material for every theme, and themes for day and night', () => {
    expect(Object.keys(MATERIALS).sort()).toEqual([...THEME_IDS].sort())
    expect(themesFor('light').length).toBeGreaterThan(1); expect(themesFor('dark').length).toBeGreaterThan(1)
  })
  for (const id of THEME_IDS) {
    const t = THEMES[id]
    it(`${id}: all text is at least 4.5:1 on every flat surface`, () => {
      const grounds = (['ground', 'paper', 'paper2', 'shutter', 'work'] as const).map(g => [g, t[g]] as const)
      expect(low([
        ...grounds.flatMap(([g, c]) => (['ink', 'ink2', 'late'] as const).map((n): [string, string, string] => [`${n} on ${g}`, t[n], c])),
        ...(['paper', 'ground'] as const).flatMap(g => Object.entries(HUES[t.scheme]).map(([n, v]): [string, string, string] => [`${n} on ${g}`, v, t[g]])),
        ['button', t.ground, t.ink], ['words on the accent', t.scheme === 'dark' ? t.ground : t.paper2, t.accent],
        ['words on a lit square', t.scheme === 'dark' ? t.ground : t.ink, t.sky],
      ], 4.5)).toEqual([])
    })
    it(`${id}: marks that carry meaning are at least 3:1 against what is behind them`, () => {
      expect(low((['ground', 'paper'] as const).flatMap((g): [string, string, string][] => [[`accent on ${g}`, t.accent, t[g]], [`edge on ${g}`, t.hot, t[g]]]), 3)).toEqual([])
    })
    it(`${id}: the wall can never come closer to its text than 4.5:1`, () => {
      const limit = wallLimit(t); expect(limit).toBeGreaterThan(0); expect(limit).toBeLessThan(1)
      for (const w of [t.ink, t.ink2, t.late]) expect(contrast(luminance(w), limit)).toBeGreaterThanOrEqual(4.5)
      expect(t.scheme === 'dark' ? luminance(t.ground) <= limit : luminance(t.ground) >= limit).toBe(true)
    })
    it(`${id}: gives every variable a colour`, () => {
      const v = themeVars(id); expect(v).toMatchObject({ '--ink-2': t.ink2, '--paper-2': t.paper2, '--blue': HUES[t.scheme].blue })
      for (const [k, c] of Object.entries(v)) { expect(k).toMatch(/^--[a-z]+(-[a-z0-9]+)*$/); expect(c, k).toMatch(/^#[0-9a-f]{6}$/) }
    })
  }
})
