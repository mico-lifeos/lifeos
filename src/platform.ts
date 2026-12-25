// What the surface around LifeOS offers. The website uses browser features; the Claude artifact replaces these at start-up
// with the artifact's own capabilities. Views ask for a feature here and hide it when it is null.
import { useSyncExternalStore } from 'react'
import type { CallTool } from './data/linkedBackend'
import type { Problem, Seen } from './domain/sources'
import type { ISODate, ISOTime, SourceName } from './domain/types'

/** Asks Claude on the viewer's own account. Only inside the Claude artifact. */
export interface AskOptions { onText?: (text: string) => void; signal?: AbortSignal; tools?: AskTool[]; fast?: boolean }
export interface AskTool { name: string; description: string; inputSchema?: object; execute: (input: Record<string, unknown>) => unknown }
export interface Ask {
  text(prompt: string | { role: 'user' | 'assistant'; content: string }[], o?: AskOptions): Promise<{ text: string; truncated: boolean }>
  json(prompt: string, o?: AskOptions): Promise<unknown>
  tools: boolean
}
/** What one reading of calendars brought. `complete`: the calendars read to their last page; only there does “not listed” mean “gone”. */
export interface CalendarRead { seen: Seen[]; complete: string[]; at: ISOTime; problem?: Problem; error?: string }
/** Google Calendar, read-only. */
export interface ExternalCalendar {
  /** The name these calendars are kept under. */
  account: string
  calendars(): Promise<{ id: string; name: string }[]>
  /** Every event of these days. `fresh`: straight from Google, not from a copy of the last minutes. Never rejects. */
  read(calendars: { id: string; name: string }[], from: ISODate, to: ISODate, tz: string, fresh: boolean): Promise<CalendarRead>
}
export type Service = Exclude<SourceName, 'classroom_list'>
/** The sign-ins the server part holds. `account` is a name the owner chose. */
export interface GoogleServer {
  /** Reads everything now; resolves when the result is kept. */ refresh(): Promise<void>
  /** Leaves LifeOS for Google's own question; Google leads back to Settings. */ connect(source: Service, account: string): Promise<void>
  /** Takes the sign-in away. `ended`: Google confirmed it. `shared`: the other source still uses this account, so the access at Google stays. */ disconnect(source: Service, account: string): Promise<{ ended: boolean; shared: boolean }>
}
export interface Desktop {
  inApp: boolean
  state: 'available' | 'installed' | 'unavailable'
  install(): Promise<string>
  /** Tray icon, global shortcut and notifications. Each asks for permission the first time. */
  enable(part: 'tray' | 'shortcut' | 'notifications'): Promise<string | null>
}
export interface Platform {
  surface: 'web' | 'claude'
  /** Offers a file to save. False when the user declined. */
  save(name: string, content: string, type: string): Promise<boolean>
  /** A system notification; false when not allowed. */
  notify(text: string): Promise<boolean>
  ask: Ask | null
  calendar: ExternalCalendar | null
  /** A server part that reads Google by itself and keeps the result in the database. Null where it is not switched on. */
  google: GoogleServer | null
  desktop: Desktop | null
  /** The website's database through the LifeOS connector; null until that connector is set up in Claude. `use` changes where every device of this artifact keeps its records. */
  link: { call: CallTool; use(mode: 'linked' | 'local', code?: string): Promise<void> } | null
}

let current: Platform = {
  surface: 'web',
  async save(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }))
    const a = Object.assign(document.createElement('a'), { href: url, download: name })
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  },
  async notify(text) {
    if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible') return false
    const reg = await navigator.serviceWorker?.getRegistration()
    if (!reg) return false
    await reg.showNotification('LifeOS', { body: text, icon: `${import.meta.env.BASE_URL}icons/icon-192.png`, tag: text })
    return true
  },
  ask: null, calendar: null, google: null, desktop: null, link: null,
}
const subs = new Set<() => void>()
export const platform = () => current
export function setPlatform(p: Partial<Platform>) { current = { ...current, ...p }; subs.forEach(f => f()) }
export const usePlatform = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => current)

/** Browser storage can be missing or refuse writes (private mode, embedded views). Preferences then last for the visit. */
export const local = {
  get(k: string) { try { return localStorage.getItem(k) } catch { return null } },
  set(k: string, v: string) { try { localStorage.setItem(k, v) } catch { /* lasts for this visit only */ } },
}
const kept = new Map<string, string | null>() // where the browser gives no storage, what is typed still lasts as long as the page
export const session = {
  get(k: string) { if (kept.has(k)) return kept.get(k)!; try { return sessionStorage.getItem(k) } catch { return null } },
  set(k: string, v: string | null) { kept.set(k, v); try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v) } catch { /* lasts for this view only */ } },
}
