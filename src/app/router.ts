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
  ['academics', /^\/(?:academics|study)$/],
  ['subject', /^\/(?:academics\/subjects|study)\/(?<id>[\w-]+)$/],
  ['focus', /^\/focus$/],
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
/** This page's address with some of its questions changed: for real links to an open task. */
export function withQuery(change: Record<string, string | null>) {
  const [path, qs = ''] = location.hash.replace(/^#/, '').split('?'), q = new URLSearchParams(qs)
  for (const [k, v] of Object.entries(change)) if (v === null) q.delete(k); else q.set(k, v)
  return `#${path || '/today'}${String(q) && `?${q}`}`
}
/** Changes what the address asks for (an open task, a view) without leaving the page. `step`: Back undoes it. */
export function setQuery(change: Record<string, string | null>, step = false) {
  const next = withQuery(change)
  if (next === location.hash) return
  try { if (step) history.pushState({ step: true }, '', next); else history.replaceState(history.state, '', next) } catch { location.hash = next; return } // some frames forbid both
  dispatchEvent(new HashChangeEvent('hashchange'))
}
/** Takes back a step made here, or changes the address when the page was opened that way. */
export const stepBack = (change: Record<string, string | null>) => { if ((history.state as { step?: boolean } | null)?.step) history.back(); else setQuery(change) }
