// Theme registry. A theme is one material (light/materials.ts) and the colours of everything that stands before it. The styles use
// nothing else, so a new theme is one material and one entry here. themes.test.ts holds every pair of colours to its contrast.
import type { ThemeId } from '../light/materials'
export type { ThemeId }
export type Scheme = 'dark' | 'light'

export interface Theme {
  name: string; mood: string; scheme: Scheme
  ground: string                      // the wall without light; also the page when the material is switched off
  ink: string; ink2: string           // text, and quieter text
  late: string                        // late, over, lost
  paper: string; paper2: string       // panels, and what stands on them
  shutter: string; work: string       // a commitment, and planned work
  sky: string; hot: string            // free time where it is drawn flat, and its brightest edge
  accent: string                      // the present moment, what is chosen, the target
  veil: [string, string]              // the flat version of the light, from beside the window to far away
  /** Colour of the light late in the day (linear). */
  dusk: [number, number, number]
}

export const THEMES: Record<ThemeId, Theme> = {
  copper: { name: 'Molten Copper', mood: 'Poured metal: cold where the day is taken, still glowing where it is free', scheme: 'dark',
    ground: '#150b07', ink: '#fbf1ea', ink2: '#e2cdc0', late: '#ffb8ab', paper: '#22140d', paper2: '#321e14', shutter: '#1a0f0a', work: '#331d12', sky: '#e58447', hot: '#ffc08c', accent: '#ff9d5c', veil: ['#7a3a1b', '#150b07'], dusk: [1, .60, .34] },
  sapphire: { name: 'Deep Sapphire', mood: 'The inside of a blue stone, facet behind facet', scheme: 'dark',
    ground: '#040a1c', ink: '#f0f5ff', ink2: '#c3d2f3', late: '#ffbcc0', paper: '#0c1735', paper2: '#15244e', shutter: '#081130', work: '#142552', sky: '#3f83ff', hot: '#a8d0ff', accent: '#79b4ff', veil: ['#1b3f96', '#040a1c'], dusk: [.86, .62, 1] },
  obsidian: { name: 'Obsidian', mood: 'Volcanic glass, nearly still: the quietest wall for long work', scheme: 'dark',
    ground: '#09090b', ink: '#f4f4f6', ink2: '#cacdd5', late: '#ffb9b0', paper: '#17171b', paper2: '#24242a', shutter: '#121216', work: '#25252d', sky: '#b7a6d6', hot: '#f1ecff', accent: '#cdbcf0', veil: ['#3b3947', '#09090b'], dusk: [1, .74, .66] },
  violet: { name: 'Cosmic Violet', mood: 'Gas between stars that lights up in open hours', scheme: 'dark',
    ground: '#0b051c', ink: '#f7f1ff', ink2: '#d5c8ee', late: '#ffb9bf', paper: '#190e36', paper2: '#27174f', shutter: '#120828', work: '#2a1656', sky: '#a45cff', hot: '#f0b4ff', accent: '#dd8cff', veil: ['#56269a', '#0b051c'], dusk: [1, .60, .68] },
  emerald: { name: 'Malachite', mood: 'Green stone grown in rings, with a thread of gold', scheme: 'dark',
    ground: '#03120d', ink: '#effaf3', ink2: '#c1dccd', late: '#ffbeb0', paper: '#0b231a', paper2: '#143529', shutter: '#071a12', work: '#133527', sky: '#2fb57f', hot: '#c6f2d8', accent: '#e9c766', veil: ['#12694a', '#03120d'], dusk: [1, .80, .48] },
  titanium: { name: 'Liquid Titanium', mood: 'Bright metal that takes straw, rose and blue where it is warm', scheme: 'light',
    ground: '#d6d9de', ink: '#121419', ink2: '#383d48', late: '#850f2c', paper: '#eceef1', paper2: '#ffffff', shutter: '#f6f7f9', work: '#dfe3ea', sky: '#7f97d6', hot: '#4a5fb0', accent: '#3a4fa8', veil: ['#ffffff', '#d0d4da'], dusk: [1, .87, .76] },
  champagne: { name: 'Champagne', mood: 'Heavy satin with the sun on its folds', scheme: 'light',
    ground: '#e9d6b9', ink: '#201408', ink2: '#4d3922', late: '#860f22', paper: '#f8eedd', paper2: '#fffaf1', shutter: '#fcf5e9', work: '#f0dfc4', sky: '#cf9440', hot: '#8a5410', accent: '#7c4a0c', veil: ['#fffaf0', '#e4cfae'], dusk: [1, .86, .74] },
  nacre: { name: 'Mother of Pearl', mood: 'The inside of a shell, laid down in thin terraces', scheme: 'light',
    ground: '#ece6ea', ink: '#1a1420', ink2: '#443a4d', late: '#870f36', paper: '#faf6f9', paper2: '#ffffff', shutter: '#fefcfe', work: '#efe5ef', sky: '#b67fc4', hot: '#7b3f8d', accent: '#74398a', veil: ['#ffffff', '#e6dde4'], dusk: [1, .88, .84] },
}
export const THEME_IDS = Object.keys(THEMES) as ThemeId[]
export const isThemeId = (v: unknown): v is ThemeId => typeof v === 'string' && Object.hasOwn(THEMES, v)
export const themesFor = (s: Scheme) => THEME_IDS.filter(id => THEMES[id].scheme === s)

/** Colours for subjects, projects and habits. They stand beside a name, never alone. */
export const HUES: Record<Scheme, Record<string, string>> = {
  light: { red: '#a6261f', orange: '#8f4409', yellow: '#6f5200', green: '#0b5e41', teal: '#0a5c66', blue: '#1b569a', indigo: '#4043a8', purple: '#643a90', pink: '#94265f', gray: '#4a5152' },
  dark: { red: '#ff9a8c', orange: '#f5b27d', yellow: '#e8c65c', green: '#75d8ae', teal: '#70d0da', blue: '#95c4f7', indigo: '#b8baff', purple: '#d0b3f1', pink: '#f6a8cd', gray: '#b6bdbc' },
}

/** A colour as amounts of light. */
export const linear = (h: string) => [1, 3, 5].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 })
/** WCAG relative luminance. */
export const luminance = (h: string) => { const [r, g, b] = linear(h); return .2126 * r + .7152 * g + .0722 * b }
export const contrast = (a: number, b: number) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05)
/** How bright (dark themes) or dark (light themes) the material may get behind words, so the weakest text keeps 4.6 : 1. */
export const wallLimit = (t: Theme) => {
  const words = [t.ink, t.ink2, t.late].map(luminance)
  return t.scheme === 'dark' ? (Math.min(...words) + .05) / 4.6 - .05 : (Math.max(...words) + .05) * 4.6 - .05
}

const kebab = (k: string) => `--${k.replace(/(\d)/, '-$1')}`
const PLAIN = ['ground', 'ink', 'ink2', 'late', 'paper', 'paper2', 'shutter', 'work', 'sky', 'hot', 'accent'] as const
/** CSS custom properties of a theme (set on <html>, or on a preview). */
export const themeVars = (id: ThemeId): Record<string, string> => {
  const t = THEMES[id]
  return { ...Object.fromEntries([...PLAIN.map(k => [kebab(k), t[k]]), ...Object.entries(HUES[t.scheme]).map(([k, v]) => [`--${k}`, v])]), '--veil': t.veil[0], '--veil-far': t.veil[1] }
}
