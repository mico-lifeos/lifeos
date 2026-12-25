// Saves what a reading of an outside source changed. The app and the server part use the same steps.
import { oldBriefs } from '../domain/briefing'
import { expired, outcome, reconcile } from '../domain/sources'
import type { ISODate } from '../domain/types'
import type { CalendarRead } from '../platform'
import type { Backend } from './backend'

const MIN = 60_000
/** Compares a reading with what is kept and saves the difference: the items first, then the note about the source. A save that breaks off is made good by the next reading.
 *  True when something was written. */
export async function keepReading(db: Pick<Backend, 'list' | 'insert' | 'update'>, id: string, read: CalendarRead & { window: { from: ISODate; to: ISODate } | null }, tz: string): Promise<boolean> {
  const [rows, states] = await Promise.all([db.list('source_items'), db.list('source_state')]), s = states.find(x => x.id === id), at = Date.parse(read.at)
  if (!s?.enabled || (s.tried_at && at <= Date.parse(s.tried_at))) return false // paused meanwhile, or another device was faster
  const on = new Set(s.containers.filter(c => c.on).map(c => c.id)), complete = read.complete.filter(c => on.has(c))
  const { add, change } = reconcile(rows, { at: read.at, tz, source: s.source, account: s.account, seen: read.seen.filter(x => on.has(x.container_id)), complete, window: read.window, before: s.cursors })
  if (add.length) await db.insert('source_items', add)
  for (const c of change) await db.update('source_items', c.id, c.patch)
  const note = outcome(s, { ...read, complete }), since = s.ok_at ? at - Date.parse(s.ok_at) : Infinity
  const news = add.length + change.length > 0
  if (!news && (note.status === s.status ? since < 10 * MIN : note.status === 'failed' && since < 30 * MIN)) return false // nothing worth a write: a short hiccup, or all as it was minutes ago
  await db.update('source_state', id, note)
  return true
}

/** What is long past leaves LifeOS: outside items after sixty days, briefings after thirty. True when something went. */
export async function sweep(db: Pick<Backend, 'list' | 'remove'>, today: ISODate, tz: string): Promise<boolean> {
  const items = expired(await db.list('source_items'), today, tz), briefs = oldBriefs(await db.list('briefings'), today)
  if (items.length) await db.remove('source_items', items)
  if (briefs.length) await db.remove('briefings', briefs)
  return items.length + briefs.length > 0
}
