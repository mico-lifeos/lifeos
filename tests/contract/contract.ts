// What every LifeOS store must do, whatever is underneath. The same checks run on the demo store, on a stand-in for the Claude
// database, on SQL through the connector, and inside a real Claude artifact (tests/contract/selftest.ts).
import { ConflictError, type Backend } from '../../src/data/backend'
import { canonical } from '../../src/data/docBackend'
import { applyImport, exportAll, planImport } from '../../src/data/portability'
import { nextTaskOccurrence } from '../../src/domain/recurrence'
import { TABLE_ORDER } from '../../src/domain/types'

export interface Check { name: string; run: (b: Backend) => Promise<void> }
function ok(v: unknown, what: string): asserts v { if (!v) throw new Error(what) }
const same = (a: unknown, b: unknown, what: string) => { if (canonical(a) !== canonical(b)) throw new Error(`${what}: ${canonical(a).slice(0, 400)} is not ${canonical(b).slice(0, 400)}`) }
const fails = async (p: Promise<unknown>, what: string) => { try { await p } catch (e) { return e } throw new Error(`${what} was accepted`) }
const id = () => crypto.randomUUID()
const byId = async (b: Backend, i: string) => (await b.list('tasks')).find(t => t.id === i)

export const CONTRACT: Check[] = [
  { name: 'fills column defaults and stamps rows', async run(b) {
    const i = id(), [t] = await b.insert('tasks', [{ id: i, title: 'Contract' }])
    same([t.id, t.status, t.priority, t.links, t.due_date], [i, 'todo', 0, [], null], 'defaults')
    ok(t.created_at && t.updated_at, 'timestamps')
    ok(await byId(b, i), 'the row can be read back')
  } },
  { name: 'accepts the same insert again after a lost reply', async run(b) {
    const row = { id: id(), title: 'Retry', due_date: '2030-02-04', recurrence: { freq: 'weekly' as const, interval: 1, anchor: '2030-02-04', byWeekday: [1] }, links: [{ url: 'https://example.com/', label: 'L' }] }
    await b.insert('tasks', [row])
    if (b.kind !== 'supabase' && b.kind !== 'linked') await b.insert('tasks', [row]) // SQL reports the duplicate instead; the app then reloads
    same((await b.list('tasks')).filter(t => t.id === row.id).length, 1, 'one row')
    await fails(b.insert('tasks', [{ ...row, title: 'Different' }]), 'another row with the same id')
  } },
  { name: 'refuses rows the database would refuse', async run(b) {
    await fails(b.insert('tasks', [{ title: '' }]), 'an empty title')
    await fails(b.insert('tasks', [{ title: 'x', due_date: '2026-12-23', due_at: '2026-12-23T01:00:00.000Z' }]), 'two kinds of deadline')
    await fails(b.insert('events', [{ title: 'x', start_at: '2026-12-23T02:00:00.000Z', end_at: '2026-12-23T01:00:00.000Z' }]), 'an event that ends before it starts')
    const [t] = await b.insert('tasks', [{ title: 'Block' }])
    await fails(b.update('tasks', t.id, { scheduled_start: '2026-12-23T02:00:00.000Z' }), 'half a planned block')
  } },
  { name: 'updates only the version it was based on', async run(b) {
    const [t] = await b.insert('tasks', [{ title: 'v1' }])
    const u = await b.update('tasks', t.id, { title: 'v2' }, t.updated_at)
    ok(Date.parse(u.updated_at) >= Date.parse(t.updated_at) && u.updated_at !== t.updated_at, 'the version moves forward')
    const e = await fails(b.update('tasks', t.id, { title: 'stale' }, t.updated_at), 'a stale edit')
    ok(e instanceof ConflictError && (e.current as { title: string }).title === 'v2', 'the conflict carries the current row')
    same((await byId(b, t.id))!.title, 'v2', 'the newer text stays')
    same((await b.update('tasks', t.id, { title: 'forced' })).title, 'forced', 'an explicit overwrite works')
  } },
  { name: 'reports an edit of a deleted row', async run(b) {
    const [t] = await b.insert('tasks', [{ title: 'gone' }])
    await b.remove('tasks', [t.id])
    const e = await fails(b.update('tasks', t.id, { title: 'x' }, t.updated_at), 'editing a deleted row')
    ok(e instanceof ConflictError && !e.current, 'the conflict says it is gone')
  } },
  { name: 'deletes children with their parent and keeps what only links to it', async run(b) {
    const s = id(), p = id(), parent = id(), child = id(), g = id()
    await b.insert('goals', [{ id: g, title: 'Goal' }])
    await b.insert('subjects', [{ id: s, name: 'Subject' }])
    await b.insert('projects', [{ id: p, name: 'Project', subject_id: s, goal_id: g }])
    await b.insert('milestones', [{ project_id: p, title: 'M' }])
    await b.insert('tasks', [{ id: parent, title: 'Parent', project_id: p, subject_id: s }])
    await b.insert('tasks', [{ id: child, title: 'Child', parent_id: parent }])
    await b.insert('academic_requirements', [{ task_id: parent }])
    await b.remove('goals', [g])
    same((await b.list('projects')).find(x => x.id === p)?.goal_id ?? null, null, 'goal link cleared')
    await b.remove('projects', [p])
    ok(!(await b.list('milestones')).some(m => m.project_id === p), 'milestones went with the project')
    same((await byId(b, parent))!.project_id, null, 'the task stays without a project')
    await b.remove('tasks', [parent])
    ok(!(await byId(b, child)), 'subtasks went with the task')
    ok(!(await b.list('academic_requirements')).some(r => r.task_id === parent), 'requirement details went with the task')
    await b.remove('subjects', [s])
  } },
  { name: 'completes a repeating task once and creates one next occurrence', async run(b) {
    const [t] = await b.insert('tasks', [{ id: id(), title: 'Weekly', due_date: '2030-01-07', estimate_min: 30, recurrence: { freq: 'weekly', interval: 1, anchor: '2030-01-07' } }])
    const next = nextTaskOccurrence(t, 'Asia/Manila', new Date('2030-01-07T02:00:00Z'))!
    const [a, c] = await Promise.all([b.completeTask(t.id, next), b.completeTask(t.id, next)]) // two devices at once
    ok(a.changed || c.changed, 'one call completed it')
    const again = await b.completeTask(t.id, next)
    same([again.changed, again.next], [false, null], 'completing again does nothing')
    const series = (await b.list('tasks')).filter(x => x.series_id === t.id).map(x => `${x.status} ${x.due_date} ${x.estimate_min}`).sort()
    same(series, ['completed 2030-01-07 30', 'todo 2030-01-14 30'], 'exactly one next occurrence')
  } },
  { name: 'continues a repeat whose occurrence was moved to an earlier day', async run(b) {
    const now = new Date('2030-03-01T02:00:00Z'), tz = 'Asia/Manila' // a Friday
    const [first] = await b.insert('tasks', [{ id: id(), title: 'Every Friday', due_date: '2030-03-01', recurrence: { freq: 'weekly', interval: 1, anchor: '2030-03-01', byWeekday: [5] } }])
    const finish = async (i: string) => { const all = await b.list('tasks'), t = all.find(x => x.id === i)!; return b.completeTask(i, nextTaskOccurrence(t, tz, now, all)) }
    const second = (await finish(first.id)).next!
    same(second.due_date, '2030-03-08', 'the next Friday')
    await b.update('tasks', second.id, { due_date: '2030-03-06' }, second.updated_at)
    const third = (await finish(second.id)).next
    same(third?.due_date, '2030-03-15', 'the Friday after the one that was done early')
    await b.update('tasks', third!.id, { due_date: '2030-03-07' }, third!.updated_at) // even before a day that is already finished
    same((await finish(third!.id)).next?.due_date, '2030-03-22', 'the series goes on')
    same((await b.list('tasks')).filter(t => t.series_id === first.id && t.status === 'todo').length, 1, 'exactly one is open')
  } },
  { name: 'keeps one log per habit and day, and one running session', async run(b) {
    const [h] = await b.insert('habits', [{ name: 'Run', start_date: '2026-12-01' }])
    await b.insert('habit_logs', [{ habit_id: h.id, log_date: '2026-12-02' }])
    await fails(b.insert('habit_logs', [{ habit_id: h.id, log_date: '2026-12-02' }]), 'a second log for the day')
    const [s] = await b.insert('focus_sessions', [{ started_at: '2026-12-23T01:00:00.000Z' }])
    await fails(b.insert('focus_sessions', [{ started_at: '2026-12-23T01:05:00.000Z' }]), 'a second running session')
    await b.update('focus_sessions', s.id, { ended_at: '2026-12-23T01:30:00.000Z' })
    await b.remove('focus_sessions', [s.id])
    await b.remove('habits', [h.id])
  } },
  { name: 'keeps notes when their subject goes, exact amounts, and one limit per category', async run(b) {
    const s = id(), n = id()
    await b.insert('subjects', [{ id: s, name: 'Subject' }])
    await b.insert('notes', [{ id: n, title: 'Formula', body: 'M = wL^2/8', subject_id: s }])
    await b.remove('subjects', [s])
    const kept = (await b.list('notes')).find(x => x.id === n)
    same([kept?.subject_id ?? null, kept?.body], [null, 'M = wL^2/8'], 'the note stays')
    const [m] = await b.insert('money_entries', [{ entry_date: '2026-12-02', amount: 149.5, category: 'Food' }])
    same([m.amount, m.kind], [149.5, 'expense'], 'amounts are numbers and exact')
    await fails(b.insert('money_entries', [{ entry_date: '2026-12-02', amount: -1, category: 'Food' }]), 'a negative amount')
    const [l] = await b.insert('money_budgets', [{ category: 'Food', monthly_limit: 3000 }])
    await fails(b.insert('money_budgets', [{ category: 'Food', monthly_limit: 5000 }]), 'a second limit for a category')
    await b.remove('money_budgets', [l.id])
    await b.remove('money_entries', [m.id])
    await b.remove('notes', [n])
  } },
  { name: 'keeps a syllabus with its subject, one row per outside item, and one briefing per day', async run(b) {
    const s = id(), t = id(), at = '2026-12-25T23:00:00.000Z'
    await b.insert('subjects', [{ id: s, name: 'Subject', objectives: 'Analyse a frame' }])
    await b.insert('tasks', [{ id: t, title: 'Plate 1' }])
    const file = { subject_id: s, file_name: 'syllabus.pdf', file_type: 'pdf' as const, file_size: 10, file_hash: 'a'.repeat(64), pages: 2, content: 'Quizzes 30%', facts: [{ kind: 'weight' as const, text: 'Quizzes 30%', page: 1, line: 3, ref: null }] }
    const [y] = await b.insert('syllabi', [file])
    same(y.facts, file.facts, 'facts come back as they were saved')
    await fails(b.insert('syllabi', [file]), 'the same file for the same subject twice')
    const work = { source: 'google_classroom' as const, account: 'School', container_id: 'c1', external_id: 'w1', kind: 'work' as const, title: 'Plate 1', status: 'assigned' as const, seen_at: at, task_id: t, subject_id: s }
    const [w] = await b.insert('source_items', [{ ...work, due_date: '2026-12-28' }])
    await fails(b.insert('source_items', [work]), 'the same item twice')
    await b.insert('source_items', [{ ...work, account: 'Second account' }])
    await fails(b.insert('source_items', [{ ...work, external_id: 'w2', due_date: '2026-12-28', due_at: at }]), 'two deadlines on one item')
    await fails(b.insert('source_items', [{ ...work, external_id: 'w3', kind: 'event', status: 'confirmed', start_at: at }]), 'an event without an end')
    await fails(b.insert('source_items', [{ ...work, external_id: 'w4', url: 'javascript:alert(1)' }]), 'a link that is no web address')
    await b.remove('tasks', [t])
    same((await b.list('source_items')).find(x => x.id === w.id)?.task_id ?? null, null, 'the outside item outlives the task')
    const [k] = await b.insert('source_state', [{ source: 'google_classroom', account: 'School' }])
    same([k.status, k.containers, k.cursors, k.enabled], ['never', [], {}, true], 'a new source has not been read')
    await fails(b.insert('source_state', [{ source: 'google_classroom', account: 'School' }]), 'a second state for one account')
    const [d] = await b.insert('briefings', [{ day: '2026-12-26', state: 'making', made_by: 'open', tried_at: at }])
    await fails(b.insert('briefings', [{ day: '2026-12-26', state: 'making', made_by: 'schedule', tried_at: at }]), 'a second briefing for a day')
    await fails(b.update('briefings', d.id, { state: 'ready' }), 'a finished briefing without its text')
    const done = await b.update('briefings', d.id, { state: 'partial', made_at: at, content: { say: 'One class today.' } })
    same([done.state, done.content], ['partial', { say: 'One class today.' }], 'the briefing is kept')
    await b.remove('subjects', [s])
    same((await b.list('syllabi')).length, 0, 'a syllabus goes with its subject')
    same((await b.list('source_items')).map(x => x.subject_id ?? null), [null, null], 'outside items stay without it')
    await b.remove('source_items', (await b.list('source_items')).map(x => x.id))
    await b.remove('source_state', [k.id])
    await b.remove('briefings', [d.id])
  } },
  { name: 'keeps the day a record was made when it comes back, and takes no day from the future', async run(b) {
    const [old, odd] = await b.insert('tasks', [{ title: 'From a backup', created_at: '2026-11-02T01:00:00.000Z' }])
      .then(async ([x]) => [x, (await b.insert('inbox_items', [{ content: 'Now' }]))[0]])
    same(+new Date(old.created_at), Date.parse('2026-11-02T01:00:00.000Z'), 'the day in the backup')
    same(Math.abs(Date.now() - +new Date(odd.created_at)) < 3_600_000, true, 'a new record is made now')
    await b.remove('tasks', [old.id]); await b.remove('inbox_items', [odd.id])
  } },
  { name: 'exports, wipes and restores everything with the same ids', async run(b) {
    await b.insert('source_items', [{ source: 'google_calendar', account: 'Personal', container_id: 'main', external_id: 'e1', kind: 'event', title: 'Dentist', status: 'confirmed', start_date: '2026-12-26', end_date: '2026-12-26', seen_at: '2026-12-25T00:00:00.000Z', was: { title: 'Dentist?' } }])
    await b.insert('briefings', [{ day: '2026-12-25', state: 'ready', made_by: 'open', tried_at: '2026-12-25T00:00:00.000Z', made_at: '2026-12-25T00:00:01.000Z', content: { say: 'Nothing is due.' } }])
    await b.insert('money_budgets', [{ category: 'Transport', monthly_limit: 1200.25 }])
    await b.insert('notes', [{ title: 'Kept', pinned: true }])
    await b.insert('events', [{ title: 'Class', kind: 'class', start_at: '2026-12-21T00:00:00.000Z', end_at: '2026-12-21T01:00:00.000Z', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1] } }])
    const file = JSON.stringify(await exportAll(b))
    const now: Record<string, Record<string, unknown>[]> = {}
    for (const t of TABLE_ORDER) now[t] = (await b.list(t)) as unknown as Record<string, unknown>[]
    const plan = planImport(file, now, 'replace')
    same(plan.errors, [], 'the export reads back cleanly')
    await applyImport(b, plan, 'replace', now)
    const strip = (rows: Record<string, unknown>[]) => rows.map(({ created_at: made, updated_at: _u, user_id: _i, ...r }) => canonical({ ...r, made: +new Date(made as string) })).sort() // the day a record was made is part of it
    for (const t of TABLE_ORDER) if (t !== 'user_settings') same(strip((await b.list(t)) as unknown as Record<string, unknown>[]), strip(now[t]), `${t} after restore`)
    // Importing the same file again in merge mode adds nothing.
    for (const t of TABLE_ORDER) now[t] = (await b.list(t)) as unknown as Record<string, unknown>[]
    same(planImport(file, now, 'merge').summary.reduce((n, s) => n + s.valid, 0), 0, 'a repeated merge adds nothing')
  } },
]

/** `trace`: what the store did during a check, kept only when it fails. */
export async function runContract(b: Backend, trace?: string[]): Promise<{ name: string; ok: boolean; ms: number; error?: string; trace?: string[] }[]> {
  const out = []
  for (const c of CONTRACT) {
    const t = performance.now()
    trace?.splice(0)
    try { await c.run(b); out.push({ name: c.name, ok: true, ms: Math.round(performance.now() - t) }) }
    catch (e) { out.push({ name: c.name, ok: false, ms: Math.round(performance.now() - t), error: (e instanceof Error ? e.message : JSON.stringify(e)).slice(0, 600), ...(trace && { trace: trace.slice(-60) }) }) }
  }
  return out
}
