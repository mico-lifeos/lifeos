import { useSyncExternalStore } from 'react'
/** Follows a media query. */
export const useMedia = (query: string) => useSyncExternalStore(cb => { const m = matchMedia(query); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }, () => matchMedia(query).matches)
/** Room for the command bar and for a task beside the page. */
export const WIDE = '(min-width: 900px)'
export const BESIDE = '(min-width: 1180px)'
/** One column: the day window lies on top and the page bar at the bottom. */
export const PHONE = '(max-width: 759px)'
