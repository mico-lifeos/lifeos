// What the server part does while LifeOS is closed: read the sources, and make the morning briefing once a day.
// The day's row in `briefings` is the lock, here and in the app: whoever writes it first makes the briefing, everyone else leaves it alone.
import { ConflictError, type Backend, type Row } from '../data/backend'
import { keepReading, sweep } from '../data/keep'
import type { Db } from '../connector/server'
import { briefDue, makeBriefing } from '../domain/briefing'
import { addDays, localDate } from '../domain/dates'
import { DEFAULTS } from '../domain/defaults'
import { stableId } from '../domain/ids'
import { AHEAD, outside } from '../domain/sources'
import { KEY, type SourceContainer, type SourceState, type TableName, type Tables, type UserSettings } from '../domain/types'
import { WORLD_TABLES, view, type WorldData } from '../domain/view'
import type { CalendarRead, Service } from '../platform'
import { GoogleError, type Google, type Listed } from './google'

export interface Keys { read(source: Service, account: string): Promise<string | null>; keep(source: Service, account: string, key: string): Promise<void>; drop(source: Service, account: string): Promise<void> }
export type Rows = Pick<Backend, 'list' | 'insert' | 'update' | 'remove'>
export interface Part { rows: Rows; keys: Keys; google: Google; now: () => Date }

const PAGE = 1000
/** The owner's rows and nobody else's. The server's own key is not bound by row-level security, so every statement names the owner. */
export function ownRows(sb: Db, owner: string): Rows {
  const from = (t: TableName) => sb.from(t as string), key = (t: TableName): string => KEY[t], good = <T>({ data, error }: { data: unknown; error: { message: string; code?: string } | null }) => { if (error) throw Object.assign(new Error(error.message), { code: error.code }); return data as T }
  return {
    async list(t) {
      const out: Row<typeof t>[] = []
      for (let i = 0; ; i += PAGE) { const rows = good<Row<typeof t>[]>(await from(t).select('*').eq('user_id', owner).order(key(t)).range(i, i + PAGE - 1)) ?? []; out.push(...rows); if (rows.length < PAGE) return out }
    },
    async insert(t, rows) { return good(await from(t).insert(rows.map(r => ({ ...r, user_id: owner })) as never).select('*')) },
    async update(t, id, patch, expected) {
      const q = from(t).update(patch as never).eq('user_id', owner).eq(key(t), id), rows = good<Row<typeof t>[]>(await (expected ? q.eq('updated_at', expected) : q).select('*'))
      if (!rows?.length) throw new ConflictError(null)
      return rows[0]
    },
    async remove(t, ids) { good(await from(t).delete().eq('user_id', owner).in(key(t), ids)) },
  }
}

/** The calendars and classes as Google lists them now. A new class is read from the start; a new calendar waits for the owner's yes, except the main one at the first sign-in. A class that has ended is switched off, so that its work does not look cancelled. */
export function containersNow({ source, containers }: Pick<SourceState, 'source' | 'containers'>, listed: Listed[]): SourceContainer[] {
  const work = source === 'google_classroom', first = !containers.length
  return [...containers.map(c => { const now = listed.find(l => l.id === c.id); return now ? { ...c, name: now.name } : work ? { ...c, on: false } : c }),
    ...listed.filter(l => !containers.some(c => c.id === l.id)).map(l => ({ id: l.id, name: l.name, on: work || (first && l.main), subject_id: null }))]
}

/** Reads one source and keeps what changed. Whatever goes wrong is noted with the source and never thrown. */
export async function readSource({ rows, keys, google, now }: Part, s: SourceState, tz: string) {
  const source = s.source as Service, at = now().toISOString(), from = localDate(at, tz), to = addDays(from, AHEAD), window = source === 'google_calendar' ? { from, to } : null
  let read: Omit<CalendarRead, 'at'>, on = s.containers.filter(c => c.on)
  try {
    const key = await keys.read(source, s.account)
    if (!key) throw new GoogleError('signed_out', 'no key')
    const token = await google.token(key), containers = containersNow(s, await google.list(source, token))
    if (JSON.stringify(containers) !== JSON.stringify(s.containers)) {
      const kept = await rows.update('source_state', s.id, { containers }, s.updated_at).catch(e => { if (e instanceof ConflictError) return null; throw e }) // the owner is changing them right now: theirs stand
      if (kept) on = kept.containers.filter(c => c.on)
    }
    read = await google.read(source, token, s.account, on, from, to, tz)
  } catch (e) { read = { seen: [], complete: [], problem: e instanceof GoogleError ? e.problem : 'failed' } }
  await keepReading(rows, s.id, { ...read, at, window }, tz)
}
/** Every source that is switched on. One that needs a new sign-in is not asked again before the owner has given it. */
export async function readAll(part: Part, tz: string) {
  const states = (await part.rows.list('source_state')).filter(s => s.enabled && s.source !== 'classroom_list' && s.status !== 'signed_out')
  await Promise.all(states.map(s => readSource(part, s, tz)))
}
export const settingsOf = async (rows: Rows): Promise<UserSettings> => ({ ...DEFAULTS.user_settings, ...(await rows.list('user_settings'))[0] }) as UserSettings

/** Started every few minutes. Makes the briefing when it is due and does nothing otherwise, however often it is started. */
export async function morningRun(part: Part): Promise<{ did: 'nothing' | 'left' | 'ready' | 'partial' | 'failed'; tries?: number }> {
  const { rows, now } = part, settings = await settingsOf(rows), tz = settings.timezone, day = localDate(now(), tz)
  const past = await rows.list('briefings'), mine = past.find(b => b.day === day) ?? null
  if (!briefDue(settings.brief, mine, now(), tz)) return { did: 'nothing' }
  const id = mine?.id ?? stableId('briefing', day), tries = Math.min(100, (mine?.tries ?? 0) + 1), claim = { state: 'making' as const, made_by: 'schedule' as const, tries, tried_at: now().toISOString() }
  let lock: string
  try { lock = (mine ? await rows.update('briefings', id, claim, mine.updated_at) : (await rows.insert('briefings', [{ id, day, ...claim }]))[0]).updated_at }
  catch (e) { if (e instanceof ConflictError || (e as { code?: string }).code === '23505') return { did: 'left' }; throw e } // another run or the open app was faster
  try {
    await readAll(part, tz)
    const lists = await Promise.all([...WORLD_TABLES, 'source_items' as const, 'source_state' as const].map(async t => [t, await rows.list(t)] as const)), all = Object.fromEntries(lists) as unknown as WorldData & Pick<{ [T in TableName]: Tables[T][] }, 'source_items' | 'source_state'>
    const v = view({ data: all, now: now(), tz, settings, external: outside(all.source_items, all.source_state, all.tasks, tz) })
    const { state, content } = makeBriefing(v, { items: all.source_items, states: all.source_state, past })
    await rows.update('briefings', id, { state, made_at: now().toISOString(), error: null, content }, lock)
    await sweep(rows, day, tz).catch(() => {}) // tomorrow is soon enough
    return { did: state, tries }
  } catch (e) {
    if (e instanceof ConflictError) return { did: 'left' } // taken over meanwhile
    const error = 'LifeOS could not finish it and tries again.' // what an earlier attempt of the day brought stays readable
    await rows.update('briefings', id, mine?.content && mine.made_at ? { state: 'partial', error } : { state: 'failed', error }, lock).catch(() => {})
    return { did: 'failed', tries }
  }
}
