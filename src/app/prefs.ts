// Non-sensitive device preferences only (appearance, theme, motion, density, sidebar). No personal records in browser storage.
import { local } from '../platform'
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
  const v = local.get(key)
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback
}
export const storedLook = (): Look => ({
  theme: (v => (isThemeId(v) ? v : 'aurora'))(local.get(K.palette)),
  appearance: pick(K.theme, ['system', 'light', 'dark'], 'dark'),
  motion: pick(K.motion, ['reduced', 'standard', 'cinematic'], 'standard'),
  background: pick(K.ambient, ['ambient', 'static'], 'ambient'),
  density: pick(K.density, ['comfortable', 'compact'], 'comfortable'),
})
export const storedAppearance = (): Appearance => storedLook().appearance

// Inside Claude the viewer sets data-theme on the page; it wins over the device setting for "System".
const systemDark = () => { const host = document.documentElement.dataset.theme; return host ? host === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches }
export const resolveScheme = (a: Appearance): Scheme => (a === 'dark' || (a === 'system' && systemDark()) ? 'dark' : 'light')

/** Applies a look to <html>: theme base colours (inline custom properties), scheme, motion, background and density. */
export function applyLook(look: Look) {
  const root = document.documentElement
  const scheme = resolveScheme(look.appearance)
  for (const [k, v] of Object.entries(themeVars(look.theme, scheme))) root.style.setProperty(k, v)
  Object.assign(root.dataset, { appearance: look.appearance, scheme, palette: look.theme, motion: look.motion, ambient: look.background, density: look.density })
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[look.theme][scheme].bg)
}

/** Saves and applies a partial change immediately. Colour changes get a short CSS settle (not View Transitions:
 *  WebKit's implementation injects a stylesheet that our CSP style-src 'self' blocks, and the change never lands). */
export function setLook(change: Partial<Look>) {
  const next = { ...storedLook(), ...change }
  if (change.theme) local.set(K.palette, next.theme)
  if (change.appearance) local.set(K.theme, next.appearance)
  if (change.motion) local.set(K.motion, next.motion)
  if (change.background) local.set(K.ambient, next.background)
  if (change.density) local.set(K.density, next.density)
  const colours = 'theme' in change || 'appearance' in change
  const calm = next.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches
  applyLook(next)
  if (colours && !calm) {
    const root = document.documentElement
    root.dataset.switching = ''
    setTimeout(() => delete root.dataset.switching, 320)
  }
  return next
}

export const sidebarCollapsed = () => local.get(K.sidebar) === '1'
export const setSidebarCollapsed = (v: boolean) => local.set(K.sidebar, v ? '1' : '0')
