// Non-sensitive device preferences only (appearance, theme, motion, density). No personal records in browser storage.
import { local } from '../platform'
import { THEMES, isThemeId, themeVars, type Scheme, type ThemeId } from './themes'

// The theme has its own key: the old one named themes that no longer exist, and keeps its value for a return to the earlier version.
const K = { appearance: 'lifeos.appearance', theme: 'lifeos.look', motion: 'lifeos.motion', density: 'lifeos.density' }

export type Appearance = 'system' | 'light' | 'dark'
export type Motion = 'reduced' | 'standard'
export type Density = 'comfortable' | 'compact'
export interface Look { theme: ThemeId; appearance: Appearance; motion: Motion; density: Density }

/** Unknown or obsolete stored values fall back to the default. */
const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  const v = local.get(key)
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback
}
export const storedLook = (): Look => ({
  theme: (v => (isThemeId(v) ? v : 'road'))(local.get(K.theme)),
  appearance: pick(K.appearance, ['system', 'light', 'dark'], 'system'),
  motion: pick(K.motion, ['reduced', 'standard'], 'standard'),
  density: pick(K.density, ['comfortable', 'compact'], 'comfortable'),
})

// Inside Claude the viewer sets data-theme on the page; it wins over the device setting for "System".
const systemDark = () => { const host = document.documentElement.dataset.theme; return host ? host === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches }
export const resolveScheme = (a: Appearance): Scheme => (a === 'dark' || (a === 'system' && systemDark()) ? 'dark' : 'light')

/** True when nothing should move: the in-app choice or the device setting. */
export const calm = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches

/** Applies a look to <html>: theme colours (inline custom properties), scheme, motion and density. */
export function applyLook(look: Look) {
  const root = document.documentElement
  const scheme = resolveScheme(look.appearance)
  for (const [k, v] of Object.entries(themeVars(look.theme, scheme))) root.style.setProperty(k, v)
  Object.assign(root.dataset, { appearance: look.appearance, scheme, palette: look.theme, motion: look.motion, density: look.density })
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[look.theme][scheme].bg)
}

/** Saves and applies a partial change immediately. */
export function setLook(change: Partial<Look>) {
  const next = { ...storedLook(), ...change }
  for (const k of Object.keys(change) as (keyof Look)[]) local.set(K[k], next[k])
  applyLook(next)
  return next
}
