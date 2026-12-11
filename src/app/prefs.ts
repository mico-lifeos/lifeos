// Non-sensitive device preferences only (appearance, theme, motion, density, sidebar). No personal records in browser storage.
import { THEMES, isThemeId, themeVars, type Scheme, type ThemeId } from './themes'

const K = {
  theme: 'lifeos.appearance', palette: 'lifeos.theme', motion: 'lifeos.motion', ambient: 'lifeos.background',
  density: 'lifeos.density', sidebar: 'lifeos.sidebarCollapsed',
}

export type Appearance = 'system' | 'light' | 'dark'
export type Motion = 'reduced' | 'standard' | 'cinematic'
export type Background = 'ambient' | 'static'
export type Density = 'comfortable' | 'compact'
export interface Look { theme: ThemeId; appearance: Appearance; motion: Motion; background: Background; density: Density }

// Unknown or obsolete stored values fall back to the defaults (Aurora, dark, standard, ambient, comfortable).
const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  const v = localStorage.getItem(key)
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback
}
export const storedLook = (): Look => ({
  theme: (v => (isThemeId(v) ? v : 'aurora'))(localStorage.getItem(K.palette)),
  appearance: pick(K.theme, ['system', 'light', 'dark'], 'dark'),
  motion: pick(K.motion, ['reduced', 'standard', 'cinematic'], 'standard'),
  background: pick(K.ambient, ['ambient', 'static'], 'ambient'),
  density: pick(K.density, ['comfortable', 'compact'], 'comfortable'),
})
export const storedAppearance = (): Appearance => storedLook().appearance

const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches
export const resolveScheme = (a: Appearance): Scheme => (a === 'dark' || (a === 'system' && systemDark()) ? 'dark' : 'light')

/** Applies a look to <html>: theme base colours (inline custom properties), scheme, motion, background and density. */
export function applyLook(look: Look) {
  const root = document.documentElement
  const scheme = resolveScheme(look.appearance)
  for (const [k, v] of Object.entries(themeVars(look.theme, scheme))) root.style.setProperty(k, v)
  Object.assign(root.dataset, { theme: look.appearance, scheme, palette: look.theme, motion: look.motion, ambient: look.background, density: look.density })
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[look.theme][scheme].bg)
}

/** Saves and applies a partial change. Colour changes cross-fade (View Transitions) unless motion is reduced. */
export function setLook(change: Partial<Look>) {
  const next = { ...storedLook(), ...change }
  if (change.theme) localStorage.setItem(K.palette, next.theme)
  if (change.appearance) localStorage.setItem(K.theme, next.appearance)
  if (change.motion) localStorage.setItem(K.motion, next.motion)
  if (change.background) localStorage.setItem(K.ambient, next.background)
  if (change.density) localStorage.setItem(K.density, next.density)
  const colours = 'theme' in change || 'appearance' in change
  const calm = next.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
  if (colours && !calm && doc.startViewTransition) doc.startViewTransition(() => applyLook(next))
  else applyLook(next)
  return next
}

/** Kept for the synced Appearance setting (user_settings.appearance). */
export function applyAppearance(a: Appearance) { setLook({ appearance: a }) }

export const sidebarCollapsed = () => localStorage.getItem(K.sidebar) === '1'
export const setSidebarCollapsed = (v: boolean) => localStorage.setItem(K.sidebar, v ? '1' : '0')
