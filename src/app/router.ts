// Hash routing: works on GitHub Pages (no server rewrites) and survives refresh / deep links.
import { useSyncExternalStore } from 'react'

export type Route = { name: string; params: Record<string, string>; query: URLSearchParams }

const PATTERNS: [string, RegExp][] = [
  ['today', /^\/?(today)?$/],
  ['tasks', /^\/tasks$/],
  ['ahead', /^\/ahead$/],
  ['areas', /^\/areas$/],
  ['calendar', /^\/calendar$/],
  ['inbox', /^\/inbox$/],
  ['projects', /^\/projects$/],
  ['project', /^\/projects\/(?<id>[\w-]+)$/],
  ['academics', /^\/academics$/],
  ['subject', /^\/academics\/subjects\/(?<id>[\w-]+)$/],
  ['money', /^\/money$/],
  ['notes', /^\/notes$/],
  ['note', /^\/notes\/(?<id>[\w-]+)$/],
  ['review', /^\/review$/],
  ['goals', /^\/goals$/],
  ['insights', /^\/insights$/],
  ['claude', /^\/claude$/],
  ['settings', /^\/settings$/],
]

export function parse(hash: string): Route {
  const raw = hash.replace(/^#/, '')
  const [path, qs = ''] = raw.split('?')
  for (const [name, re] of PATTERNS) {
    const m = path.match(re)
    if (m) return { name, params: { ...m.groups }, query: new URLSearchParams(qs) }
  }
  return { name: 'notfound', params: {}, query: new URLSearchParams(qs) }
}

let cached = { hash: '', route: parse('') }
const snapshot = () => {
  if (location.hash !== cached.hash) cached = { hash: location.hash, route: parse(location.hash) }
  return cached.route
}
export const useRoute = () => useSyncExternalStore(cb => { addEventListener('hashchange', cb); return () => removeEventListener('hashchange', cb) }, snapshot)
export const navigate = (path: string) => { location.hash = path.startsWith('#') ? path : `#${path}` }
export const href = (path: string) => `#${path}`
