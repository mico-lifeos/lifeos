// Adapter between LifeOS and the Claude artifact runtime (contract 0.2.x). Every capability may be missing: its feature is then hidden.
import { localDate, localMinutes } from '../domain/dates'
import type { CalItem } from '../domain/calendar'
import type { ClaudeDb } from '../data/claudeStore'
import type { CallTool } from '../data/linkedBackend'
import { local, setPlatform, type Ask, type Desktop, type ExternalCalendar } from '../platform'
import icon from '../../public/icons/icon-192.png?url'

/* eslint-disable @typescript-eslint/no-explicit-any -- the runtime is typed by its published contract, not by a package */
type Use = (name: string) => Promise<any>
const use: Use = name => { const c = (window as any).claude; return c?.use ? c.use(name).catch(() => null) : Promise.resolve(null) }

type Source = { mode: 'linked' | 'local'; code: string }
export interface Host extends Source { db: ClaudeDb | null; isOwner: boolean }
const SOURCE = 'meta/source' // which database holds the records, for every device that opens this artifact
const toSource = (s: { exists: boolean; data(): any }): Source => { const d = s.exists ? s.data() : null; return { mode: d?.mode === 'linked' ? 'linked' : 'local', code: String(d?.code ?? '') } }
/** Only storage's own answer counts. A copy kept on this device may be from before the records moved, and would send writes to the wrong place. */
async function readSource(db: ClaudeDb): Promise<Source> {
  for (let n = 0; ; n++) {
    const s = await db.doc(SOURCE).get()
    if (!s.metadata?.fromCache) return toSource(s)
    if (n >= 20) throw new Error('Claude storage has not answered.')
    await new Promise(r => setTimeout(r, 500))
  }
}

/** Waits only for storage and ownership. A capability that a view lacks can take a minute to say so; its feature appears if and when it answers. */
export async function connectHost(onCapture: () => void, onMoved: (to: Source['mode']) => void): Promise<Host> {
  const downloads = use('downloads'), desktop = use('desktop'), mcp = use('mcp')
  setPlatform({
    surface: 'claude',
    async save(filename, data) {
      const d = await downloads
      if (!d) throw new Error('this view cannot save files. Open LifeOS on claude.ai or in Claude Desktop.')
      try { return (await d.save({ filename, data })).status === 'saved' } catch (e: any) { if (e?.code === 'declined') return false; throw new Error(e?.message ?? 'the file could not be saved') }
    },
    async notify(body) { const d = await desktop; if (!d?.notification || !parts().includes('notifications')) return false; try { await d.notification.show({ body: body.slice(0, 300) }); return true } catch { return false } },
  })
  void use('sample').then(async s => { if (s) setPlatform({ ask: await makeAsk(s) }) })
  void mcp.then(m => { if (m) setPlatform({ calendar: makeCalendar(m) }) })
  void desktop.then(async d => { if (d) setPlatform({ desktop: await makeDesktop(d, onCapture) }) })
  const [db, user] = await Promise.all([use('db'), use('user')])
  const isOwner = user ? await user.isOwner() === true : false
  if (!db || !isOwner) return { db, isOwner, mode: 'local', code: '' }
  const link = mcp.then(async m => { // only once the LifeOS connector is declared and set up
    const call = m ? await makeLink(m) : null
    if (call) setPlatform({ link: { call, use: async (mode, code = '') => { await db.doc(SOURCE).set({ mode, code, at: new Date().toISOString() }) } } })
  })
  const source = await readSource(db)
  if (source.mode === 'linked') await link
  // Another window or device may move the records while this one is open. It must stop writing at once.
  db.doc(SOURCE).onSnapshot((s: any) => { if (!s.metadata?.fromCache && toSource(s).mode !== source.mode) onMoved(toSource(s).mode) }, () => {})
  return { db, isOwner, ...source }
}

// ---------------------------------------------------------------- the website's database, through the LifeOS connector
const LIFEOS = 'LifeOS'
const LINK_ERROR: Record<string, string> = {
  needs_reauth: 'Sign in to the LifeOS connector again in Claude’s connector settings.', server_not_connected: 'The LifeOS connector is not connected in Claude.',
  not_in_manifest: 'You did not allow LifeOS to use its connector here.', approval_required: 'Claude needs your approval to change LifeOS records. The change was not saved.',
  response_too_large: 'The answer was too large for Claude to pass on.', app_only: 'The website no longer accepts this artifact’s code. Create a new one there (Settings, LifeOS in Claude) and enter it in Settings here.', server_unavailable: 'The LifeOS database did not answer. If it was unused for a week, Supabase may have paused it: open the Supabase dashboard and restore it.',
}
async function makeLink(mcp: any): Promise<CallTool | null> {
  const known = await mcp.listTools(LIFEOS).catch(() => null)
  if (!known?.servers?.some((s: any) => s.server === LIFEOS)) return null
  return async (tool, input) => {
    // Never from a cache, reads included: an identical read still under way from before a change would otherwise answer for the one after it.
    try { return (await mcp.callTool(LIFEOS, tool, input, { cache: false })).payload }
    catch (e: any) {
      if (e?.code === 'tool_error') { // the database's own refusal
        let inner: { message?: string; code?: string } | undefined
        try { inner = JSON.parse(e.result?.content?.[0]?.text).error } catch { /* not ours */ }
        throw Object.assign(new Error(LINK_ERROR[inner?.code ?? ''] ?? inner?.message ?? 'The LifeOS database refused this.'), { code: inner?.code })
      }
      throw new Error(LINK_ERROR[e?.code] ?? 'The LifeOS database could not be reached. Your change was not saved.')
    }
  }
}

// ---------------------------------------------------------------- Claude
async function makeAsk(sample: any): Promise<Ask> {
  const limits = await sample.limits().catch(() => null)
  return {
    tools: !!limits?.tools,
    text: (prompt, o = {}) => sample(prompt, { cache: o.tools ? undefined : false, signal: o.signal, tools: o.tools, modelTier: o.fast ? 'quick' : 'default', onText: o.onText && ((u: { text: string }) => o.onText!(u.text)) }),
    json: (prompt, o = {}) => sample.json(prompt, { signal: o.signal, modelTier: o.fast ? 'quick' : 'default' }),
  }
}

// ---------------------------------------------------------------- Google Calendar (read-only)
const GOOGLE = 'Google Calendar'
const DENIED = ['needs_reauth', 'server_not_connected', 'not_in_manifest', 'blocked_by_policy', 'approval_required', 'selection_required', 'not_granted', 'consent_required', 'held_export']
const CAL_ERROR: Record<string, string> = {
  needs_reauth: 'Google Calendar needs you to sign in again in Claude’s connector settings.', server_not_connected: 'Google Calendar is not connected in Claude.',
  not_in_manifest: 'You did not allow LifeOS to read Google Calendar here.', approval_required: 'Google Calendar needs your approval. Turn it off and on again in Settings.', selection_required: 'Choose which Google Calendar connector to use in Claude.',
}
const calError = (e: any) => CAL_ERROR[e?.code] ?? 'Google Calendar did not answer. Showing what was loaded before.'

/** Exported for tests. Skips cancelled events and anything without a usable time. */
export function toItems(events: any[], tz: string): CalItem[] {
  const out: CalItem[] = []
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || e.status === 'cancelled' || typeof e.id !== 'string') continue
    const base = { kind: 'event' as const, title: String(e.summary ?? '(no title)').slice(0, 300), source: 'external' as const, sourceId: e.id, recurring: false, subjectId: null, categoryId: null, free: e.transparency === 'transparent',
      url: typeof e.htmlLink === 'string' && e.htmlLink.startsWith('https://') ? e.htmlLink : undefined }
    if (e.start?.date && e.end?.date) { // all-day; Google's end date is exclusive
      const last = new Date(Date.parse(e.end.date) - 86_400_000).toISOString().slice(0, 10)
      out.push({ ...base, key: `x:${e.id}`, date: e.start.date, endDate: last < e.start.date ? e.start.date : last, allDay: true })
    } else if (e.start?.dateTime && e.end?.dateTime) {
      const start = new Date(e.start.dateTime), end = new Date(e.end.dateTime)
      if (Number.isNaN(+start) || Number.isNaN(+end)) continue
      const startMin = localMinutes(start, tz)
      out.push({ ...base, key: `x:${e.id}`, date: localDate(start, tz), endDate: localDate(new Date(Math.max(+start, +end - 1)), tz), allDay: false, start: start.toISOString(), end: end.toISOString(), startMin, endMin: startMin + (+end - +start) / 60_000 })
    }
  }
  return out
}
function makeCalendar(mcp: any): ExternalCalendar {
  return {
    async calendars() {
      try {
        const r = await mcp.callTool(GOOGLE, 'list_calendars', { pageSize: 100 })
        return (r.payload?.calendars ?? []).filter((c: any) => typeof c?.id === 'string').map((c: any) => ({ id: c.id, name: String(c.summary ?? c.id).slice(0, 120) }))
      } catch (e) { throw new Error(calError(e)) }
    },
    watch(ids, from, to, tz, cb) {
      const byId = new Map<string, CalItem[]>()
      let at = Date.now()
      const offs = ids.map(id => mcp.watchTool(GOOGLE, 'list_events', { calendarId: id, startTime: `${from}T00:00:00`, endTime: `${to}T23:59:59`, timeZone: tz, pageSize: 250, orderBy: 'startTime' }, (ev: any) => {
        if (ev.type === 'error') { if (DENIED.includes(ev.error?.code)) { byId.clear(); cb({ items: [], at }) } return cb({ error: calError(ev.error) }) }
        byId.set(id, toItems(ev.result?.payload?.events, tz))
        at = ev.result?.cache?.storedAt ?? Date.now()
        cb({ items: [...byId.values()].flat(), at })
      }, { cache: { staleTime: 5 * 60_000, gcTime: 24 * 3600_000 }, refetchInterval: 15 * 60_000 }))
      return () => offs.forEach((off: () => void) => off())
    },
  }
}

// ---------------------------------------------------------------- Windows / Mac app
type Part = 'tray' | 'shortcut' | 'notifications'
const PERMISSION: Record<Part, string> = { tray: 'menu-bar', shortcut: 'shortcuts', notifications: 'notifications' }
const parts = (): Part[] => (local.get('lifeos.desktop') ?? '').split(',').filter((p): p is Part => p in PERMISSION)
export const SHORTCUT = 'Alt+Shift+L'

async function pngData(size = 192): Promise<string> {
  const img = new Image()
  img.src = icon
  await img.decode()
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size })
  c.getContext('2d')!.drawImage(img, 0, 0, size, size)
  return c.toDataURL('image/png')
}
async function makeDesktop(d: any, onCapture: () => void): Promise<Desktop> {
  const inApp = !!d.permissions && !!d.window
  const state = await d.install.state().catch(() => 'unavailable')
  const bring = async () => { try { await d.window.show() } catch { /* the page is still usable */ } }
  const run: Record<Part, () => Promise<void>> = {
    async tray() { await d.tray.set({ icon: await pngData(64), iconIsTemplate: false, toolTip: 'Quick capture and today', menu: [
      { label: 'Quick capture', click: () => { void bring(); onCapture() } }, { label: 'Open Today', click: () => { void bring(); location.hash = '#/today' } }] }) },
    async shortcut() { if (!await d.globalShortcut.register(SHORTCUT, () => { void bring(); onCapture() })) throw new Error(`${SHORTCUT} is used by another app.`) },
    async notifications() { await d.permissions.request(['notifications']); if (await d.permissions.state('notifications') !== 'granted') throw new Error('Notifications are not allowed for this app.') },
  }
  if (inApp) {
    pngData(256).then(p => d.app.dock.setIcon(p)).catch(() => {})
    // Bring back what was enabled before, without asking: after an update the permission has to be given again from Settings.
    for (const p of parts()) d.permissions.state(PERMISSION[p]).then((s: string) => (s === 'granted' && p !== 'notifications' ? run[p]() : undefined)).catch(() => {})
  }
  return {
    inApp, state,
    async install() { try { return state === 'installed' && d.install.open ? await d.install.open() : await d.install.request() } catch { return 'failed' } },
    async enable(p) {
      try { await run[p](); local.set('lifeos.desktop', [...new Set([...parts(), p])].join(',')); return null }
      catch (e: any) { return /^EPERM/.test(e?.message ?? '') ? 'Not allowed. You can change this in the app’s Permissions.' : String(e?.message ?? 'Not available on this computer.').replace(/^[A-Z]+: /, '') }
    },
  }
}
