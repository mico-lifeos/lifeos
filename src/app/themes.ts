// Theme registry. Each theme defines a small set of base colours per scheme; tokens.css derives every
// surface, border, glow, gradient and state from them, so adding a theme means adding one entry here
// (contrast is enforced for every theme x scheme by themes.test.ts).
export type Scheme = 'dark' | 'light'

export interface ThemeBase {
  bg: string; bg2: string            // canvas (top -> bottom gradient)
  surface: string; surface2: string  // opaque base / elevated surfaces
  ink: string; ink2: string; ink3: string
  tint: string                       // neutral hue for lines, controls, hovers
  primary: string                    // brand light: atmosphere, glow, rings, charts
  secondary: string                  // depth: second atmosphere layer, selected-state blend
  glint: string                      // highlight: now marker, chart start, reflections
  ambient: string                    // third, directional atmosphere light (e.g. Aurora's warm edge)
  accent: string                     // text/icon accent, >= 4.5:1 on surfaces
  fill1: string; fill2: string       // primary action gradient
  onFill: string                     // text on the action gradient
  atmo: [number, number, number, number] // atmosphere strength (% alpha) for primary, secondary, ambient, glint
}

export interface Theme { id: ThemeId; name: string; mood: string; dark: ThemeBase; light: ThemeBase }

export const THEME_IDS = ['aurora', 'glacier', 'nebula', 'emerald', 'eclipse', 'ember', 'obsidian'] as const
export type ThemeId = typeof THEME_IDS[number]

export const THEMES: Record<ThemeId, Theme> = {
  aurora: {
    id: 'aurora', name: 'Aurora', mood: 'Signature midnight blue with violet depth and a warm edge',
    dark: {
      bg: '#05070d', bg2: '#080d19', surface: '#101725', surface2: '#151e30',
      ink: '#f3f5fa', ink2: '#a8b2c7', ink3: '#8b97ae', tint: '#94aadc',
      primary: '#5085ff', secondary: '#8b5cf6', glint: '#50c8ff', ambient: '#f5a86a',
      accent: '#7ea6ff', fill1: '#3a67e8', fill2: '#5a55ec', onFill: '#ffffff', atmo: [30, 26, 13, 10],
    },
    light: {
      bg: '#eef1f8', bg2: '#e6eaf5', surface: '#ffffff', surface2: '#f6f8fc',
      ink: '#0e1424', ink2: '#3c4559', ink3: '#5a6478', tint: '#0e1424',
      primary: '#5085ff', secondary: '#8b5cf6', glint: '#50c8ff', ambient: '#f5a86a',
      accent: '#2f5bd8', fill1: '#3a67e8', fill2: '#5a55ec', onFill: '#ffffff', atmo: [22, 16, 16, 12],
    },
  },
  glacier: {
    id: 'glacier', name: 'Glacier', mood: 'Cool oceanic clarity, ice cyan and sapphire',
    dark: {
      bg: '#030b14', bg2: '#05162a', surface: '#0c1928', surface2: '#112236',
      ink: '#eef8ff', ink2: '#a3bccf', ink3: '#86a0b5', tint: '#8fc2e0',
      primary: '#38bdf8', secondary: '#2563eb', glint: '#a5f3fc', ambient: '#22d3ee',
      accent: '#7dd3fc', fill1: '#0277b6', fill2: '#1d4ed8', onFill: '#ffffff', atmo: [24, 30, 12, 9],
    },
    light: {
      bg: '#edf5fa', bg2: '#e1eef7', surface: '#ffffff', surface2: '#f3f9fc',
      ink: '#071827', ink2: '#2c4457', ink3: '#4c6478', tint: '#071827',
      primary: '#38bdf8', secondary: '#2563eb', glint: '#a5f3fc', ambient: '#93c5fd',
      accent: '#0369a1', fill1: '#0277b6', fill2: '#1d4ed8', onFill: '#ffffff', atmo: [22, 12, 18, 18],
    },
  },
  nebula: {
    id: 'nebula', name: 'Nebula', mood: 'Cosmic violet atmosphere, near-black and luminous',
    dark: {
      bg: '#090611', bg2: '#130b24', surface: '#151022', surface2: '#1d1630',
      ink: '#f6f2fd', ink2: '#b9aecf', ink3: '#9d92b5', tint: '#b8a3e6',
      primary: '#8b5cf6', secondary: '#6d28d9', glint: '#c4b5fd', ambient: '#c026d3',
      accent: '#c4b5fd', fill1: '#7c3aed', fill2: '#5b21b6', onFill: '#ffffff', atmo: [36, 34, 12, 12],
    },
    light: {
      bg: '#f3f0fb', bg2: '#ebe5f8', surface: '#ffffff', surface2: '#f8f6fd',
      ink: '#150d26', ink2: '#3e3456', ink3: '#5e5476', tint: '#150d26',
      primary: '#8b5cf6', secondary: '#6d28d9', glint: '#c4b5fd', ambient: '#f0abfc',
      accent: '#6d28d9', fill1: '#7c3aed', fill2: '#5b21b6', onFill: '#ffffff', atmo: [22, 12, 16, 20],
    },
  },
  emerald: {
    id: 'emerald', name: 'Emerald', mood: 'Calm forest glass with restrained green light',
    dark: {
      bg: '#050e0b', bg2: '#071812', surface: '#10201b', surface2: '#152a23',
      ink: '#effaf5', ink2: '#a8c4b8', ink3: '#8aa89b', tint: '#9ad6bd',
      primary: '#10b981', secondary: '#059669', glint: '#a7f3d0', ambient: '#84cc16',
      accent: '#6ee7b7', fill1: '#34d399', fill2: '#0ea371', onFill: '#03140d', atmo: [22, 20, 8, 8],
    },
    light: {
      bg: '#eef6f2', bg2: '#e3f0e9', surface: '#ffffff', surface2: '#f4faf7',
      ink: '#06170f', ink2: '#2c4a3d', ink3: '#4b6a5c', tint: '#06170f',
      primary: '#10b981', secondary: '#059669', glint: '#a7f3d0', ambient: '#bef264',
      accent: '#047857', fill1: '#34d399', fill2: '#0ea371', onFill: '#03140d', atmo: [18, 10, 14, 18],
    },
  },
  eclipse: {
    id: 'eclipse', name: 'Eclipse', mood: 'Blackened burgundy with controlled magenta light',
    dark: {
      bg: '#100710', bg2: '#1a0a19', surface: '#1c111f', surface2: '#26172a',
      ink: '#fcf2fb', ink2: '#cbb1c9', ink3: '#ae94ad', tint: '#e2a6dd',
      primary: '#d946ef', secondary: '#ec4899', glint: '#f0abfc', ambient: '#7c3aed',
      accent: '#f0abfc', fill1: '#b62ac9', fill2: '#be185d', onFill: '#ffffff', atmo: [24, 20, 22, 8],
    },
    light: {
      bg: '#faf0f8', bg2: '#f5e6f2', surface: '#ffffff', surface2: '#fcf6fb',
      ink: '#220a20', ink2: '#4f3049', ink3: '#6e4f68', tint: '#220a20',
      primary: '#d946ef', secondary: '#ec4899', glint: '#f0abfc', ambient: '#c4b5fd',
      accent: '#a21caf', fill1: '#b62ac9', fill2: '#be185d', onFill: '#ffffff', atmo: [16, 12, 16, 16],
    },
  },
  ember: {
    id: 'ember', name: 'Ember', mood: 'Warm bronze darkness with concentrated amber light',
    dark: {
      bg: '#100b08', bg2: '#1a110b', surface: '#201711', surface2: '#2a1f17',
      ink: '#fcf6ef', ink2: '#cbb9a7', ink3: '#ad9a87', tint: '#e2bc94',
      primary: '#f59e0b', secondary: '#ea580c', glint: '#fde68a', ambient: '#b45309',
      accent: '#fcd34d', fill1: '#fbbf24', fill2: '#f07a1a', onFill: '#1c0d02', atmo: [20, 22, 18, 7],
    },
    light: {
      bg: '#faf5ef', bg2: '#f5ecdf', surface: '#ffffff', surface2: '#fcf8f3',
      ink: '#1f1206', ink2: '#4d3a28', ink3: '#6c5744', tint: '#1f1206',
      primary: '#f59e0b', secondary: '#ea580c', glint: '#fde68a', ambient: '#fdba74',
      accent: '#9a4a06', fill1: '#fbbf24', fill2: '#f07a1a', onFill: '#1c0d02', atmo: [18, 12, 18, 22],
    },
  },
  obsidian: {
    id: 'obsidian', name: 'Obsidian', mood: 'Understated graphite with platinum reflections',
    dark: {
      bg: '#080809', bg2: '#0d0d0f', surface: '#141416', surface2: '#1b1b1e',
      ink: '#f4f4f5', ink2: '#b4b4bb', ink3: '#94949c', tint: '#c8c8d0',
      primary: '#d4d4d8', secondary: '#71717a', glint: '#f4f4f5', ambient: '#a1a1aa',
      accent: '#e4e4e7', fill1: '#f4f4f5', fill2: '#a1a1aa', onFill: '#0b0b0c', atmo: [9, 12, 6, 5],
    },
    light: {
      bg: '#f2f2f3', bg2: '#e9e9eb', surface: '#ffffff', surface2: '#f7f7f8',
      ink: '#0b0b0c', ink2: '#3f3f46', ink3: '#5c5c66', tint: '#0b0b0c',
      primary: '#a1a1aa', secondary: '#71717a', glint: '#e4e4e7', ambient: '#d4d4d8',
      accent: '#3f3f46', fill1: '#3f3f46', fill2: '#18181b', onFill: '#ffffff', atmo: [14, 10, 14, 12],
    },
  },
}

export const isThemeId = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v)

const VARS: [keyof Omit<ThemeBase, 'atmo'>, string][] = [
  ['bg', '--bg'], ['bg2', '--bg-2'], ['surface', '--surface'], ['surface2', '--surface-2'], ['ink', '--ink'], ['ink2', '--ink-2'], ['ink3', '--ink-3'],
  ['tint', '--tint'], ['primary', '--primary'], ['secondary', '--secondary'], ['glint', '--glint'], ['ambient', '--ambient'], ['accent', '--accent'],
  ['fill1', '--fill-1'], ['fill2', '--fill-2'], ['onFill', '--accent-ink'],
]
/** CSS custom properties for a theme in a scheme (set on <html>, or on a preview element with class "theme-scope"). */
export function themeVars(id: ThemeId, scheme: Scheme): Record<string, string> {
  const b = THEMES[id][scheme]
  const out: Record<string, string> = Object.fromEntries(VARS.map(([k, v]) => [v, b[k]]))
  b.atmo.forEach((n, i) => { out[`--atmo-${i + 1}`] = `${n}%` })
  return out
}
