// Export (JSON / CSV / ICS) and validated JSON import. Import is a trust boundary: every row is parsed with a
// strict schema (unknown keys dropped, user_id never imported; the database assigns ownership).
import { z } from 'zod'
import { addDays, diffDays, isISODate, localDate, localTime, today, zoned } from '../domain/dates'
import { between, toRRule } from '../domain/recurrence'
import { FOREIGN_KEYS, KEY, TABLE_ORDER, type CalendarEvent, type TableName, type Task } from '../domain/types'
import { cap, many } from '../domain/words'
import type { Backend, Damaged } from './backend'

const SECTIONS: Partial<Record<TableName, string>> = {
  user_settings: 'Preferences', grading_categories: 'Grading', study_topics: 'Topics', academic_requirements: 'Coursework', assessments: 'Grades', inbox_items: 'Inbox', habit_logs: 'Habit entries', focus_sessions: 'Focus times',
  activity: 'Changes by Claude', money_entries: 'Money', money_budgets: 'Budgets', source_items: 'From Google', source_state: 'Google sources',
}
/** What a part of the backup is called on the screen. */
export const sectionName = (t: TableName) => SECTIONS[t] ?? cap(t)

export const FORMAT = 'lifeos-export'
export const VERSION = 4 // 2 adds goals, habits, habit_logs, focus_sessions and activity; 3 notes, money_entries and money_budgets; 4 syllabi, sources and briefings. Older files still import

const uuid = z.uuid()
const date = z.string().refine(isISODate, 'invalid date')
const ts = z.iso.datetime({ offset: true })
const nul = <T extends z.ZodType>(t: T) => t.nullable().optional().default(null as never)
const text = (max: number) => z.string().max(max)
const prio = z.number().int().min(0).max(4)
/** Centavos at most, as the database column stores it: a longer fraction would come back changed. */
const money = z.number().positive().max(9_999_999_999.99).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 1e-4, 'more than two decimals')
const minute = z.number().int().min(0).max(1439)
const source = z.enum(['google_calendar', 'google_classroom', 'classroom_list'])
const color = z.enum(['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'])
const link = z.object({ label: text(80).optional(), url: z.url({ protocol: /^(https?|mailto)$/ }) })
const recurrence = z.object({
  freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']), interval: z.number().int().min(1).max(99),
  byWeekday: z.array(z.number().int().min(0).max(6)).max(7).optional(), until: date.optional(), anchor: date.optional(),
})
const stamps = { created_at: ts.optional(), updated_at: ts.optional() }

export const SCHEMAS = {
  user_settings: z.object({ display_name: nul(text(80)), timezone: text(64), week_start: z.union([z.literal(0), z.literal(1), z.literal(6)]),
    appearance: z.enum(['system', 'light', 'dark']), default_calendar_view: z.enum(['day', 'week', 'month', 'agenda']), default_priority: prio,
    review_ladder: z.array(z.number().int().min(1).max(3650)).min(1).max(12), reminders_enabled: z.boolean(),
    plan_start: z.number().int().min(0).max(1439).default(480), plan_end: z.number().int().min(1).max(1440).default(1320), default_estimate: z.number().int().min(5).max(600).default(45),
    today_layout: nul(z.object({ order: z.array(text(40)).max(40), hidden: z.array(text(40)).max(40) })), assistant_auto: z.array(text(40)).max(20).default([]),
    currency: z.string().regex(/^[A-Z]{3}$/).default('PHP'), daily_limit: z.number().int().min(30).max(960).default(300),
    brief: z.object({ on: z.boolean(), at: minute, notify: z.boolean(), quiet: nul(z.tuple([minute, minute])) }).default({ on: true, at: 420, notify: false, quiet: null }), ...stamps }),
  categories: z.object({ id: uuid, name: text(60).min(1), color, sort_order: z.number(), ...stamps }),
  terms: z.object({ id: uuid, name: text(80).min(1), school_year: nul(text(20)), start_date: nul(date), end_date: nul(date), is_current: z.boolean(), ...stamps }),
  subjects: z.object({ id: uuid, term_id: nul(uuid), code: nul(text(30)), name: text(120).min(1), professor: nul(text(120)), units: nul(z.number().min(0).max(30)),
    color, grading_method: z.enum(['points', 'average']), target_percent: nul(z.number().min(0).max(100)), official_grade: nul(text(10)),
    notes: nul(text(5000)), objectives: nul(text(5000)), sort_order: z.number().default(0), archived: z.boolean(), ...stamps }),
  grading_categories: z.object({ id: uuid, subject_id: uuid, name: text(60).min(1), weight: z.number().min(0).max(100), sort_order: z.number(), ...stamps }),
  study_topics: z.object({ id: uuid, subject_id: uuid, title: text(200).min(1), status: z.enum(['not_started', 'learning', 'reviewing', 'mastered']),
    step: z.number().int().min(0), last_reviewed_on: nul(date), next_review_on: nul(date), sort_order: z.number().default(0), ...stamps }),
  projects: z.object({ id: uuid, name: text(120).min(1), description: nul(text(5000)), objective: nul(text(1000)), category_id: nul(uuid), subject_id: nul(uuid),
    status: z.enum(['planned', 'active', 'on_hold', 'completed', 'archived']), priority: prio, deadline: nul(date), links: z.array(link).max(50),
    notes: nul(text(20000)), completed_at: nul(ts), goal_id: nul(uuid), ...stamps }),
  milestones: z.object({ id: uuid, project_id: uuid, title: text(200).min(1), due_date: nul(date), completed_at: nul(ts), sort_order: z.number(), ...stamps }),
  tasks: z.object({ id: uuid, kind: z.enum(['task', 'requirement', 'study']), title: text(300).min(1), notes: nul(text(20000)),
    status: z.enum(['inbox', 'todo', 'in_progress', 'waiting', 'completed', 'archived']), priority: prio, category_id: nul(uuid), project_id: nul(uuid),
    subject_id: nul(uuid), topic_id: nul(uuid), parent_id: nul(uuid), due_date: nul(date), due_at: nul(ts), scheduled_start: nul(ts), scheduled_end: nul(ts),
    estimate_min: nul(z.number().int().min(1).max(10080)), focus_date: nul(date), recurrence: nul(recurrence), series_id: nul(uuid),
    links: z.array(link).max(50), sort_order: z.number(), completed_at: nul(ts), ...stamps }),
  academic_requirements: z.object({ task_id: uuid, requirement_type: z.enum(['assignment', 'quiz', 'exam', 'project', 'lab', 'report', 'recitation', 'other']),
    submission_state: z.enum(['not_submitted', 'submitted', 'confirmed', 'graded']), submitted_at: nul(ts), submission_url: nul(z.url({ protocol: /^https?$/ })), ...stamps }),
  assessments: z.object({ id: uuid, subject_id: uuid, category_id: nul(uuid), task_id: nul(uuid), title: text(200).min(1), score: nul(z.number().min(0)),
    max_score: z.number().positive(), graded_on: nul(date), ...stamps }),
  events: z.object({ id: uuid, kind: z.enum(['event', 'class', 'exam']), title: text(300).min(1), notes: nul(text(10000)), location: nul(text(300)),
    category_id: nul(uuid), subject_id: nul(uuid), all_day: z.boolean(), start_at: nul(ts), end_at: nul(ts), start_date: nul(date), end_date: nul(date),
    recurrence: nul(recurrence), exdates: z.array(date).max(1000), external_source: nul(z.literal('google')), external_id: nul(text(500)), external_etag: nul(text(500)), ...stamps }),
  inbox_items: z.object({ id: uuid, kind: z.enum(['note', 'task', 'idea', 'url', 'academic', 'project', 'reminder']), content: text(10000).min(1),
    url: nul(text(2000)), processed_at: nul(ts), outcome: nul(z.enum(['task', 'event', 'project', 'requirement', 'note', 'money', 'archived'])), ...stamps }),
  goals: z.object({ id: uuid, title: text(200).min(1), why: nul(text(2000)), area: z.enum(['academics', 'career', 'health', 'finance', 'personal', 'skills']),
    status: z.enum(['active', 'paused', 'achieved', 'dropped']), target_date: nul(date), metric_unit: nul(text(30)), metric_target: nul(z.number().positive()),
    metric_current: nul(z.number()), achieved_at: nul(ts), sort_order: z.number(), ...stamps }),
  habits: z.object({ id: uuid, name: text(120).min(1), goal_id: nul(uuid), weekdays: z.array(z.number().int().min(0).max(6)).max(7), times_per_week: z.number().int().min(1).max(7),
    unit: nul(text(30)), color, start_date: date, archived: z.boolean(), sort_order: z.number(), ...stamps }),
  habit_logs: z.object({ id: uuid, habit_id: uuid, log_date: date, amount: nul(z.number()), ...stamps }),
  focus_sessions: z.object({ id: uuid, task_id: nul(uuid), subject_id: nul(uuid), started_at: ts, ended_at: nul(ts), ...stamps }),
  activity: z.object({ id: uuid, source: z.enum(['claude', 'connector']), action: text(60), summary: text(2000), undo: nul(z.record(z.string(), z.unknown())), undone_at: nul(ts), ...stamps }),
  notes: z.object({ id: uuid, title: text(200).min(1), body: nul(text(20000)), subject_id: nul(uuid), project_id: nul(uuid), pinned: z.boolean(), ...stamps }),
  money_entries: z.object({ id: uuid, entry_date: date, kind: z.enum(['expense', 'income']), amount: money, category: text(60).min(1), note: nul(text(300)), ...stamps }),
  money_budgets: z.object({ id: uuid, category: text(60).min(1), monthly_limit: money, ...stamps }),
  syllabi: z.object({ id: uuid, subject_id: uuid, file_name: text(255).min(1), file_type: z.enum(['pdf', 'docx', 'text']), file_size: z.number().int().min(0),
    file_hash: z.string().regex(/^[0-9a-f]{64}$/), pages: nul(z.number().int().min(1).max(5000)), content: nul(text(100000)),
    facts: z.array(z.object({ kind: z.enum(['name', 'code', 'professor', 'units', 'term', 'class', 'weight', 'topic', 'objective', 'date']), text: text(500), page: nul(z.number().int()), line: z.number().int(),
      ref: nul(z.object({ table: text(40), id: text(40) })) })).max(1000), ...stamps }),
  source_items: z.object({ id: uuid, source, account: text(60).min(1), container_id: text(500).min(1), container_name: nul(text(200)), external_id: text(1100).min(1),
    kind: z.enum(['event', 'work']), title: text(500).min(1), start_at: nul(ts), end_at: nul(ts), start_date: nul(date), end_date: nul(date), due_at: nul(ts), due_date: nul(date),
    free: z.boolean(), status: z.enum(['confirmed', 'tentative', 'cancelled', 'assigned', 'missing', 'handed_in', 'returned', 'unknown']), location: nul(text(500)),
    url: nul(z.url({ protocol: /^https$/ }).max(2000)), version: nul(text(500)), source_updated_at: nul(ts), seen_at: ts, baseline: z.boolean(), changed_at: nul(ts),
    was: nul(z.record(z.string(), z.unknown())), gone_at: nul(ts), hidden: z.boolean(), task_id: nul(uuid), event_id: nul(uuid), subject_id: nul(uuid), ...stamps }),
  source_state: z.object({ id: uuid, source, account: text(60).min(1), enabled: z.boolean(), status: z.enum(['never', 'ok', 'partial', 'failed', 'signed_out', 'refused']),
    ok_at: nul(ts), tried_at: nul(ts), error: nul(text(300)), baseline_at: nul(ts), cursors: z.record(z.string(), z.string()),
    containers: z.array(z.object({ id: text(500), name: text(200), on: z.boolean(), subject_id: nul(uuid) })).max(200), ...stamps }),
  briefings: z.object({ id: uuid, day: date, state: z.enum(['making', 'ready', 'partial', 'failed']), made_by: z.enum(['schedule', 'open', 'you']), tries: z.number().int().min(1).max(100),
    tried_at: ts, made_at: nul(ts), error: nul(text(300)), content: nul(z.record(z.string(), z.unknown())), seen_at: nul(ts), ...stamps }),
} satisfies Record<TableName, z.ZodType>

// Cross-field rules mirrored from the database CHECK constraints. A row that would be rejected by the database is
// reported here instead, so an import never stops half-way on one bad record.
type R = Record<string, unknown>
const after = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && Date.parse(a) > Date.parse(b)
const CROSS: Partial<Record<TableName, (r: R) => string | null>> = {
  terms: r => (r.start_date && r.end_date && (r.end_date as string) < (r.start_date as string) ? 'end date is before start date' : null),
  study_topics: r => ((r.step as number) > 32767 ? 'step is too large' : null),
  tasks: r => r.due_date && r.due_at ? 'has both a due date and a due time'
    : (r.scheduled_start == null) !== (r.scheduled_end == null) ? 'planned block needs both start and end'
    : r.scheduled_start && !after(r.scheduled_end, r.scheduled_start) ? 'planned block ends before it starts'
    : r.status !== 'archived' && (r.status === 'completed') !== (r.completed_at != null) ? 'completed status and completion time disagree'
    : r.parent_id && r.recurrence ? 'a subtask cannot repeat' : null,
  assessments: r => (r.score != null && (r.score as number) > (r.max_score as number) * 2 ? 'score is more than twice the maximum' : null),
  user_settings: r => ((r.plan_end as number) <= (r.plan_start as number) ? 'planning hours must end after they start' : null),
  focus_sessions: r => (r.ended_at && Date.parse(r.ended_at as string) < Date.parse(r.started_at as string) ? 'ends before it starts' : null),
  events: r => r.all_day
    ? (!r.start_date || !r.end_date || (r.end_date as string) < (r.start_date as string) || r.start_at || r.end_at ? 'all-day event needs valid start and end dates only' : null)
    : (!after(r.end_at, r.start_at) || r.start_date || r.end_date ? 'timed event needs a start and a later end time only' : null),
  source_items: r => r.kind === 'work'
    ? (r.start_at || r.end_at || r.start_date || r.end_date || (r.due_at && r.due_date) ? 'coursework has one deadline and no times of its own' : null)
    : r.due_at || r.due_date || !!r.start_at === !!r.start_date || !!r.start_at !== !!r.end_at || !!r.start_date !== !!r.end_date || after(r.start_at, r.end_at) || (r.end_date as string) < (r.start_date as string) ? 'an event needs a start and an end, as times or as days' : null,
  briefings: r => (r.state !== 'making' && (r.state === 'failed') === !!(r.made_at && r.content) ? 'state and content disagree' : null),
}

/** Columns that together may stand only once, as in the database. */
export const UNIQUE: Partial<Record<TableName, string[]>> = {
  syllabi: ['subject_id', 'file_hash'], source_items: ['source', 'account', 'container_id', 'external_id'], source_state: ['source', 'account'], briefings: ['day'],
}

/** Why the database would refuse this row, or null when it is fine. */
export function rowProblem(table: TableName, row: Record<string, unknown>): string | null {
  const p = SCHEMAS[table].safeParse(row)
  if (!p.success) return `${p.error.issues[0].path.join('.')}: ${p.error.issues[0].message}`
  return CROSS[table]?.(p.data as R) ?? null
}

export type Rows = Partial<Record<TableName, Record<string, unknown>[]>>
/** `damaged`: rows LifeOS could not read, kept as they are stored. They are not restored by an import. */
export type Snapshot = { format: typeof FORMAT; version: number; exported_at: string; tables: Rows; damaged?: Damaged[] }

export async function exportAll(backend: Backend): Promise<Snapshot> {
  const tables: Snapshot['tables'] = {}
  for (const t of TABLE_ORDER) {
    tables[t] = (await backend.list(t)).map(r => { const { user_id: _u, ...rest } = r as unknown as Record<string, unknown>; return rest })
  }
  const damaged = backend.damaged?.() ?? []
  return { format: FORMAT, version: VERSION, exported_at: new Date().toISOString(), tables, ...(damaged.length && { damaged }) }
}
/** What to tell the user after a backup; never a plain success when something could not be read. */
export const backupMessage = (s: Snapshot) => (s.damaged ? `Backup saved, but ${s.damaged.length} damaged record${s.damaged.length === 1 ? '' : 's'} could not be read. ${s.damaged.length === 1 ? 'It is' : 'They are'} kept in the file as found and cannot be restored.` : 'Backup saved. Keep it somewhere private.')

/** Rows whose parent no longer exists, left behind when a delete was cut short. */
export function orphans(all: Rows): Damaged[] {
  const out = new Map<string, Damaged>()
  for (const [child, col, parent, mode] of FOREIGN_KEYS) {
    if (mode !== 'cascade') continue
    const have = new Set((all[parent] ?? []).map(r => r[KEY[parent]]))
    for (const row of all[child] ?? []) { const key = row[KEY[child]] as string; if (row[col] && !have.has(row[col])) out.set(`${child}/${key}`, { table: child, key, problem: 'belongs to something that was deleted', row }) }
  }
  return [...out.values()]
}

const INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d/
/** One spelling per value: key order, time notation and missing fields do not count as differences. */
const plain = (v: unknown): unknown => (typeof v === 'string' && INSTANT.test(v) && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : Array.isArray(v) ? v.map(plain)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, plain(x)])) : v ?? null)
export interface Difference { table: TableName; key: string; title: string; fields: string[]; here: Record<string, unknown>; there: Record<string, unknown> }
/** What LifeOS made or read by itself stands where it already is. Of such rows only what you decided yourself can differ. */
const DECIDED: Partial<Record<TableName, string[]>> = { briefings: [], source_state: ['enabled', 'containers'], source_items: ['hidden', 'task_id', 'event_id', 'subject_id'] }
/** Records that exist on both sides but do not say the same. `key` is the other side's. */
export function differences(here: Rows, there: Rows): Difference[] {
  const out: Difference[] = []
  for (const t of TABLE_ORDER) {
    const theirs = new Map((there[t] ?? []).map(r => [t === 'user_settings' ? '' : r[KEY[t]], r]))
    for (const a of here[t] ?? []) {
      const b = theirs.get(t === 'user_settings' ? '' : a[KEY[t]])
      const [x, y] = [a, b].map(r => (r ? SCHEMAS[t].safeParse(r).data as Record<string, unknown> | undefined : undefined))
      if (!b || !x || !y) continue
      const fields = Object.keys(x).filter(k => (DECIDED[t]?.includes(k) ?? (k !== 'created_at' && k !== 'updated_at')) && JSON.stringify(plain(x[k])) !== JSON.stringify(plain(y[k])))
      if (fields.length) out.push({ table: t, key: b[KEY[t]] as string, title: String(a.title ?? a.name ?? a.content ?? a.log_date ?? a.category ?? sectionName(t)), fields, here: x, there: y })
    }
  }
  return out
}

export type ImportPlan = {
  rows: Partial<Record<TableName, Record<string, unknown>[]>>
  summary: { table: TableName; total: number; valid: number; existing: number; invalid: number }[]
  errors: string[]
  /** Merge only: records that are already here but say something else in the file (`here` = the file, `there` = the current row). */
  differ?: Difference[]
}

/** Parses and validates a file. Nothing is written. */
export function planImport(raw: string, existing: Partial<Record<TableName, Record<string, unknown>[]>>, mode: 'merge' | 'replace'): ImportPlan {
  const errors: string[] = []
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return { rows: {}, summary: [], errors: ['The file is not valid JSON.'] } }
  const head = z.object({ format: z.literal(FORMAT), version: z.number().int(), tables: z.record(z.string(), z.array(z.unknown())), damaged: z.array(z.unknown()).optional() }).safeParse(parsed)
  if (!head.success) return { rows: {}, summary: [], errors: ['This is not a LifeOS export file.'] }
  if (head.data.version > VERSION) return { rows: {}, summary: [], errors: [`Export format v${head.data.version} is newer than this app supports (v${VERSION}).`] }
  const unknownTables = Object.keys(head.data.tables).filter(t => !TABLE_ORDER.includes(t as TableName))
  if (unknownTables.length) errors.push(`Ignored unknown sections: ${unknownTables.join(', ')}`)
  if (head.data.damaged?.length) errors.push(`${head.data.damaged.length} damaged record${head.data.damaged.length === 1 ? '' : 's'} in this file could not be read when it was saved and cannot be restored.`)

  const rows: ImportPlan['rows'] = {}
  const summary: ImportPlan['summary'] = []
  const known: Rows = {}
  for (const t of TABLE_ORDER) {
    const list = head.data.tables[t] ?? []
    const have = new Set((existing[t] ?? []).map(r => r[KEY[t]] as string))
    const ok: Record<string, unknown>[] = []
    let invalid = 0, dup = 0
    list.forEach((r, i) => {
      const p = SCHEMAS[t].safeParse(r)
      if (!p.success) { invalid++; if (errors.length < 20) errors.push(`${sectionName(t)}, record ${i + 1} is left out: ${p.error.issues[0].path.join('.')} (${p.error.issues[0].message}).`); return }
      const bad = CROSS[t]?.(p.data as R)
      if (bad) { invalid++; if (errors.length < 20) errors.push(`${sectionName(t)}, record ${i + 1} is left out: ${bad}`); return }
      const key = t === 'user_settings' ? 'settings' : (p.data as Record<string, unknown>)[KEY[t]] as string
      if (mode === 'merge' && (t === 'user_settings' ? have.size > 0 : have.has(key))) { dup++; (known[t] ??= []).push(p.data as Record<string, unknown>); return }
      ok.push(p.data as Record<string, unknown>)
    })
    if (t === 'tasks') { // unique (series_id, occurrence day) in the database
      const seen = new Set<string>(mode === 'merge' ? (existing.tasks ?? []).map(r => `${r.series_id}|${(r.due_date as string) ?? (r.due_at as string | null)?.slice(0, 10)}`) : [])
      for (let k = ok.length - 1; k >= 0; k--) {
        const r = ok[k]; const day = (r.due_date as string) ?? (r.due_at as string | null)?.slice(0, 10)
        if (!r.series_id || !day) continue
        const sig = `${r.series_id}|${day}`
        if (seen.has(sig)) { ok.splice(k, 1); invalid++; if (errors.length < 20) errors.push(`A repeating task is in the file twice for ${day}. One of them is left out.`) }
        seen.add(sig)
      }
    }
    if (t === 'user_settings' && ok.length > 1) ok.splice(1)
    if (t === 'habit_logs') { // unique (habit_id, log_date)
      const seen = new Set(mode === 'merge' ? (existing.habit_logs ?? []).map(r => `${r.habit_id}|${r.log_date}`) : [])
      for (let k = 0; k < ok.length; k++) { const sig = `${ok[k].habit_id}|${ok[k].log_date}`; if (seen.has(sig)) { ok.splice(k--, 1); dup++ } seen.add(sig) }
    }
    const same = UNIQUE[t]
    if (same) {
      const sig = (r: Record<string, unknown>) => same.map(c => r[c]).join('|'), seen = new Set(mode === 'merge' ? (existing[t] ?? []).map(sig) : [])
      for (let k = 0; k < ok.length; k++) { if (seen.has(sig(ok[k]))) { ok.splice(k--, 1); dup++ } else seen.add(sig(ok[k])) }
    }
    if (t === 'money_budgets') { // unique (category)
      const mine = new Map(mode === 'merge' ? (existing.money_budgets ?? []).map(r => [r.category, r.id]) : []), seen = new Set(mine.keys())
      for (let k = 0; k < ok.length; k++) {
        const c = ok[k].category
        if (seen.has(c)) { const [r] = ok.splice(k--, 1); dup++; if (mine.has(c)) (known[t] ??= []).push({ ...r, id: mine.get(c) }) } // listed as a difference when the limit is not the same
        seen.add(c)
      }
    }
    if (t === 'focus_sessions') for (let k = ok.length - 1; k >= 0; k--) if (!ok[k].ended_at) { ok.splice(k, 1); invalid++; if (errors.length < 20) errors.push('A focus session that was still running is not imported.') }
    rows[t] = ok
    if (list.length) summary.push({ table: t, total: list.length, valid: ok.length, existing: dup, invalid })
  }
  // Referential sanity: children must point at parents present after import.
  const ids = (t: TableName) => new Set([...(mode === 'merge' ? (existing[t] ?? []).map(r => r[KEY[t]] as string) : []), ...(rows[t] ?? []).map(r => r[KEY[t]] as string)])
  for (const [child, col, parent, mode] of FOREIGN_KEYS) {
    const p = ids(parent)
    const bad = (rows[child] ?? []).filter(r => r[col] && !p.has(r[col] as string))
    if (!bad.length) continue
    errors.push(`${sectionName(child)}: ${many(bad.length, 'record')} without the entry in ${sectionName(parent)} that ${bad.length === 1 ? 'it belongs' : 'they belong'} to, ${mode === 'cascade' && col !== 'parent_id' ? 'left out' : 'kept without that link'}.`)
    if (mode === 'cascade' && col !== 'parent_id') rows[child] = rows[child]!.filter(r => !bad.includes(r))
    else for (const r of bad) r[col] = null
  }
  return { rows, summary, errors, ...(mode === 'merge' && { differ: differences(known, existing) }) }
}

/** Applies a plan. Parents first; subtasks after their parents. `overwrite`: records that differ take the file's version, unless they changed meanwhile. Returns rows written. */
export async function applyImport(backend: Backend, plan: ImportPlan, mode: 'merge' | 'replace', existing: Partial<Record<TableName, Record<string, unknown>[]>>, overwrite: Difference[] = []) {
  const no = await backend.refuses?.(plan.rows) // before the first delete, not after
  if (no) throw Object.assign(new Error(`${no} Nothing was changed.`), { untouched: true })
  if (mode === 'replace') {
    for (const t of [...TABLE_ORDER].reverse()) {
      const keys = (existing[t] ?? []).map(r => r[KEY[t]] as string)
      for (let i = 0; i < keys.length; i += 200) await backend.remove(t, keys.slice(i, i + 200))
    }
  }
  let written = 0
  for (const t of TABLE_ORDER) {
    let list = plan.rows[t] ?? []
    const strip = ({ created_at: made, updated_at: _u, ...rest }: Record<string, unknown>) => (typeof made === 'string' && +new Date(made) <= Date.now() ? { ...rest, created_at: made } : rest) // a record keeps the day it was made
    if (t === 'tasks') { // parents before subtasks
      list = [...list.filter(r => !r.parent_id), ...list.filter(r => r.parent_id)]
    }
    for (let i = 0; i < list.length; i += 200) {
      await backend.insert(t, list.slice(i, i + 200).map(strip) as never)
      written += Math.min(200, list.length - i)
    }
  }
  for (const d of overwrite) { await backend.update(d.table, d.key, Object.fromEntries(d.fields.map(k => [k, d.here[k]])) as never, d.there.updated_at as string); written++ }
  return written
}

// ---------------------------------------------------------------- CSV + ICS
const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return ''
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}` // neutralise spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}
export function toCSV(rows: Record<string, unknown>[], columns: string[]) {
  return [columns.join(','), ...rows.map(r => columns.map(c => csvCell(r[c])).join(','))].join('\r\n') + '\r\n'
}
export const TASK_COLUMNS = ['id', 'title', 'kind', 'status', 'priority', 'due_date', 'due_at', 'scheduled_start', 'scheduled_end', 'estimate_min', 'project_id', 'subject_id', 'completed_at', 'created_at', 'notes']
export const EVENT_COLUMNS = ['id', 'title', 'kind', 'all_day', 'start_date', 'end_date', 'start_at', 'end_at', 'location', 'subject_id', 'recurrence', 'notes']
export const ASSESSMENT_COLUMNS = ['id', 'subject_id', 'category_id', 'title', 'score', 'max_score', 'graded_on']

const icsEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const icsDate = (d: string) => d.replaceAll('-', '')
const icsStamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
const fold = (line: string) => { const out: string[] = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74) } out.push(s); return out.join('\r\n') }

/** The hours of a time zone between two days, as a calendar file needs them: one block, and one for every change of the clock. */
function icsZone(tz: string, from: string, to: string) {
  const MIN = 60_000, DAY = 1440 * MIN, day = (d: string) => Date.parse(`${d}T00:00:00Z`)
  const offset = (ms: number) => { const iso = new Date(ms).toISOString(); return Math.round((Date.parse(`${localDate(iso, tz)}T${localTime(iso, tz)}:00Z`) - Math.floor(ms / MIN) * MIN) / MIN) }
  const say = (m: number) => `${m < 0 ? '-' : '+'}${String(Math.floor(Math.abs(m) / 60)).padStart(2, '0')}${String(Math.abs(m) % 60).padStart(2, '0')}`
  const block = (kind: string, at: string, before: number, after: number) => [`BEGIN:${kind}`, `DTSTART:${at}`, `TZOFFSETFROM:${say(before)}`, `TZOFFSETTO:${say(after)}`, `END:${kind}`]
  let was = offset(day(from) - DAY)
  const out = ['BEGIN:VTIMEZONE', `TZID:${tz}`, ...block('STANDARD', '19700101T000000', was, was)]
  for (let ms = day(from); ms <= day(to) + DAY; ms += DAY) {
    const next = offset(ms)
    if (next === was) continue
    let lo = ms - DAY, hi = ms
    while (hi - lo > MIN) { const mid = lo + Math.floor((hi - lo) / MIN / 2) * MIN; if (offset(mid) === was) lo = mid; else hi = mid }
    out.push(...block(next > was ? 'DAYLIGHT' : 'STANDARD', icsStamp(new Date(hi + was * MIN).toISOString()).slice(0, -1), was, next))
    was = next
  }
  return [...out, 'END:VTIMEZONE']
}

/** iCalendar of events and task deadlines. Single times are exported in UTC, all-day values as dates, and what repeats in the owner's own zone:
 *  “every Monday” in UTC would be Tuesday in Manila for a class before 8:00 AM. */
export function toICS(events: CalendarEvent[], tasks: Task[], tz: string) {
  const now = icsStamp(new Date().toISOString())
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LifeOS//EN', 'CALSCALE:GREGORIAN']
  const timed = events.filter(e => e.recurrence && !e.all_day && e.start_at && e.end_at), starts = timed.map(e => localDate(e.start_at!, tz)).sort()
  if (timed.length) lines.push(...icsZone(tz, starts[0], [...timed.map(e => e.recurrence!.until ?? ''), addDays(today(tz), 1100)].sort().at(-1)!))
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.id}@lifeos`, `DTSTAMP:${now}`, `SUMMARY:${icsEscape(e.title)}`)
    // The first day of a calendar file's rule always counts, so it has to be one that fits.
    const d = e.all_day ? e.start_date : e.start_at && localDate(e.start_at, tz), wait = e.recurrence && d ? diffDays(d, between(e.recurrence, d, d, addDays(d, 400))[0] ?? d) : 0
    const own = (day: string, iso: string) => `;TZID=${tz}:${icsDate(day)}T${localTime(iso, tz).replace(':', '')}00`
    if (e.all_day && e.start_date && e.end_date) lines.push(`DTSTART;VALUE=DATE:${icsDate(addDays(e.start_date, wait))}`, `DTEND;VALUE=DATE:${icsDate(addDays(e.end_date, wait + 1))}`)
    else if (e.start_at && e.end_at && e.recurrence) for (const [name, at] of [['DTSTART', e.start_at], ['DTEND', e.end_at]]) lines.push(name + own(addDays(localDate(at, tz), wait), at))
    else if (e.start_at && e.end_at) lines.push(`DTSTART:${icsStamp(e.start_at)}`, `DTEND:${icsStamp(e.end_at)}`)
    if (e.recurrence) {
      lines.push(`RRULE:${toRRule(e.recurrence, !e.all_day && e.recurrence.until ? icsStamp(zoned(e.recurrence.until, '23:59', tz)) : undefined)}`)
      for (const x of e.exdates) lines.push(e.all_day ? `EXDATE;VALUE=DATE:${icsDate(x)}` : `EXDATE${own(x, e.start_at!)}`)
    }
    if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`)
    if (e.notes) lines.push(`DESCRIPTION:${icsEscape(e.notes)}`)
    lines.push(`CATEGORIES:${e.kind.toUpperCase()}`, 'END:VEVENT')
  }
  for (const t of tasks) {
    if (t.parent_id || t.status === 'archived' || (!t.due_date && !t.due_at)) continue
    lines.push('BEGIN:VEVENT', `UID:${t.id}-due@lifeos`, `DTSTAMP:${now}`, `SUMMARY:${icsEscape(`Due: ${t.title}`)}`)
    if (t.due_date) lines.push(`DTSTART;VALUE=DATE:${icsDate(t.due_date)}`, `DTEND;VALUE=DATE:${icsDate(addDays(t.due_date, 1))}`)
    else lines.push(`DTSTART:${icsStamp(t.due_at!)}`, `DTEND:${icsStamp(t.due_at!)}`)
    lines.push('CATEGORIES:DEADLINE', 'TRANSP:TRANSPARENT', 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
