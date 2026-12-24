// Theme registry. A theme is the ground, the road and the colours that carry meaning; styles/base.css uses nothing else, so a new
// theme is one entry here. Contrast is enforced for every theme and scheme by themes.test.ts.
export type Scheme = 'dark' | 'light'

export interface ThemeBase {
  bg: string; up: string             // ground, and a raised or selected surface
  ink: string; ink2: string          // text, and quieter text
  line: string                       // rules between things
  road: string; road2: string        // the band that shows time, and its hour lines
  on: string; on2: string            // text on the road
  bar: string; onBar: string; onBar2: string // the command bar
  now: string; onNow: string         // the present moment and what is chosen; always a fill with dark text
  over: string                       // too much, late, or lost
  go: string                         // room, and the limit line
}
export interface Theme { id: ThemeId; name: string; mood: string; dark: ThemeBase; light: ThemeBase }

export const THEME_IDS = ['road', 'plain', 'guide'] as const
export type ThemeId = typeof THEME_IDS[number]

export const THEMES: Record<ThemeId, Theme> = {
  road: {
    id: 'road', name: 'Road', mood: 'Concrete by day, asphalt by night, yellow for now',
    light: { bg: '#dcdfdd', up: '#ebedeb', ink: '#191c1d', ink2: '#474e4f', line: '#b3bab6', road: '#2a2e30', road2: '#43494b', on: '#f1f2ee', on2: '#b9c0be', bar: '#191c1d', onBar: '#f1f2ee', onBar2: '#a9b1af', now: '#ffc51f', onNow: '#191c1d', over: '#a81f18', go: '#005c42' },
    dark: { bg: '#1a1d1e', up: '#262b2c', ink: '#ecede8', ink2: '#a9b1b0', line: '#3d4344', road: '#0c0e0f', road2: '#2c3132', on: '#ecede8', on2: '#a9b1b0', bar: '#2c3233', onBar: '#ecede8', onBar2: '#b4bcba', now: '#ffc51f', onNow: '#191c1d', over: '#ff8474', go: '#54c79c' },
  },
  plain: {
    id: 'plain', name: 'Plain', mood: 'White or black with the strongest contrast',
    light: { bg: '#ffffff', up: '#f0f0f0', ink: '#000000', ink2: '#3a3a3a', line: '#b8b8b8', road: '#000000', road2: '#3d3d3d', on: '#ffffff', on2: '#cfcfcf', bar: '#000000', onBar: '#ffffff', onBar2: '#c4c4c4', now: '#ffd23d', onNow: '#000000', over: '#a30000', go: '#005230' },
    dark: { bg: '#000000', up: '#1c1c1c', ink: '#ffffff', ink2: '#c9c9c9', line: '#4a4a4a', road: '#141414', road2: '#3a3a3a', on: '#ffffff', on2: '#c9c9c9', bar: '#262626', onBar: '#ffffff', onBar2: '#cccccc', now: '#ffd23d', onNow: '#000000', over: '#ff9a8c', go: '#6fe0b0' },
  },
  guide: {
    id: 'guide', name: 'Guide sign', mood: 'Expressway green with white lettering',
    light: { bg: '#e3eae5', up: '#f1f5f2', ink: '#0c2219', ink2: '#3c5247', line: '#b2c2b8', road: '#0a4a33', road2: '#2a6a51', on: '#ffffff', on2: '#c4dbd0', bar: '#0a3525', onBar: '#ffffff', onBar2: '#b7cfc4', now: '#ffc51f', onNow: '#0c2219', over: '#a3201a', go: '#00563b' },
    dark: { bg: '#0b231a', up: '#15332a', ink: '#eef5f1', ink2: '#abc4b8', line: '#2f5143', road: '#06150f', road2: '#234236', on: '#eef5f1', on2: '#abc4b8', bar: '#1c4236', onBar: '#eef5f1', onBar2: '#bcd2c8', now: '#ffc51f', onNow: '#0c2219', over: '#ff9c8e', go: '#6cd6ac' },
  },
}
export const isThemeId = (v: unknown): v is ThemeId => typeof v === 'string' && (THEME_IDS as readonly string[]).includes(v)

/** Colours for subjects, projects and habits. They stand beside a name, never alone. */
export const HUES: Record<Scheme, Record<string, string>> = {
  light: { red: '#a6261f', orange: '#8f4409', yellow: '#6f5200', green: '#0b5e41', teal: '#0a5c66', blue: '#1b569a', indigo: '#4043a8', purple: '#643a90', pink: '#94265f', gray: '#4a5152' },
  dark: { red: '#ff9080', orange: '#f0a56a', yellow: '#e3bd4a', green: '#66cfa4', teal: '#62c8d3', blue: '#86bbf4', indigo: '#aeb0ff', purple: '#c9a8ee', pink: '#f39ac4', gray: '#abb3b2' },
}

const kebab = (k: string) => `--${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`).replace(/(\d)/, '-$1')}`
/** CSS custom properties for a theme in a scheme (set on <html>, or on a preview). */
export const themeVars = (id: ThemeId, scheme: Scheme): Record<string, string> =>
  Object.fromEntries([...Object.entries(THEMES[id][scheme]), ...Object.entries(HUES[scheme])].map(([k, v]) => [kebab(k), v]))
