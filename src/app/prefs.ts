// Non-sensitive device preferences only (appearance, themes, background, motion, density, keys). No personal records in browser storage.
import { local } from '../platform'
import { THEMES, isThemeId, themeVars, type Scheme, type ThemeId } from './themes'

// Themes have their own keys: the old ones named looks that no longer exist, and keep their value for a return to the earlier version.
const K = { appearance: 'lifeos.appearance', day: 'lifeos.day', night: 'lifeos.night', backdrop: 'lifeos.backdrop', motion: 'lifeos.motion', density: 'lifeos.density', keys: 'lifeos.keys' }

export type Appearance = 'system' | 'light' | 'dark'
export type Motion = 'reduced' | 'standard'
export type Density = 'comfortable' | 'compact'
export type Backdrop = 'moving' | 'still' | 'plain'
export interface Look { day: ThemeId; night: ThemeId; appearance: Appearance; backdrop: Backdrop; motion: Motion; density: Density; keys: 'on' | 'off' }

/** Unknown or obsolete stored values fall back to the default. */
const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  const v = local.get(key)
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback
}
const theme = (key: string, scheme: Scheme, fallback: ThemeId) => { const v = local.get(key); return isThemeId(v) && THEMES[v].scheme === scheme ? v : fallback }
export const storedLook = (): Look => ({
  day: theme(K.day, 'light', 'titanium'), night: theme(K.night, 'dark', 'copper'),
  appearance: pick(K.appearance, ['system', 'light', 'dark'], 'system'),
  backdrop: pick(K.backdrop, ['moving', 'still', 'plain'], 'moving'),
  motion: pick(K.motion, ['reduced', 'standard'], 'standard'),
  density: pick(K.density, ['comfortable', 'compact'], 'comfortable'),
  keys: pick(K.keys, ['on', 'off'], 'on'),
})

// Inside Claude the viewer sets data-theme on the page; it wins over the device setting for "System".
const systemDark = () => { const host = document.documentElement.dataset.theme; return host ? host === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches }
export const resolveScheme = (a: Appearance): Scheme => (a === 'dark' || (a === 'system' && systemDark()) ? 'dark' : 'light')
/** The theme on screen now. */
export const themeOf = (look: Look): ThemeId => (resolveScheme(look.appearance) === 'dark' ? look.night : look.day)

/** True when nothing should move: the in-app choice or the device setting. */
export const calm = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches

/** Applies a look to <html>: theme colours (inline custom properties), scheme, motion and density. The wall listens for the event. */
export function applyLook(look: Look) {
  const root = document.documentElement, id = themeOf(look)
  for (const [k, v] of Object.entries(themeVars(id))) root.style.setProperty(k, v)
  Object.assign(root.dataset, { appearance: look.appearance, scheme: THEMES[id].scheme, look: id, backdrop: look.backdrop, motion: look.motion, density: look.density })
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[id].ground)
  dispatchEvent(new Event('lifeos:look'))
}

/** Saves and applies a partial change immediately. */
export function setLook(change: Partial<Look>) {
  const next = { ...storedLook(), ...change }
  for (const k of Object.keys(change) as (keyof Look)[]) local.set(K[k], next[k])
  applyLook(next)
  return next
}
/** Puts a theme on screen now. If the device mode asks for the other kind, the appearance follows the choice. */
export function chooseTheme(id: ThemeId) {
  const s = THEMES[id].scheme, look = storedLook()
  return setLook({ [s === 'dark' ? 'night' : 'day']: id, ...(resolveScheme(look.appearance) !== s && { appearance: s }) })
}
