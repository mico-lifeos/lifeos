// Non-sensitive device preferences only (appearance, sidebar state). No personal records in browser storage.
const K = { theme: 'lifeos.appearance', sidebar: 'lifeos.sidebarCollapsed' }

export type Appearance = 'system' | 'light' | 'dark'
export function applyAppearance(a: Appearance) {
  document.documentElement.dataset.theme = a
  const dark = a === 'dark' || (a === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.scheme = dark ? 'dark' : 'light' // tokens.css keys off the resolved scheme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#05070d' : '#eef1f8')
  localStorage.setItem(K.theme, a)
}
export const storedAppearance = (): Appearance => (localStorage.getItem(K.theme) as Appearance) || 'system'
export const sidebarCollapsed = () => localStorage.getItem(K.sidebar) === '1'
export const setSidebarCollapsed = (v: boolean) => localStorage.setItem(K.sidebar, v ? '1' : '0')
