import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { as, createDb, INTRUDER, OWNER } from './harness'

let db: Awaited<ReturnType<typeof createDb>>
const TABLES = ['user_settings', 'categories', 'terms', 'subjects', 'grading_categories', 'study_topics', 'projects',
  'milestones', 'tasks', 'academic_requirements', 'assessments', 'events', 'inbox_items',
  'goals', 'habits', 'habit_logs', 'focus_sessions', 'activity', 'notes', 'money_entries', 'money_budgets', 'syllabi', 'source_items', 'source_state', 'briefings']

beforeAll(async () => { db = await createDb() }, 60_000)

describe('anonymous visitor', () => {
  it.each(TABLES)('has no access to %s', async t => {
    await expect(as(db, 'anon', `select * from public.${t}`)).rejects.toThrow(/permission denied/)
  })
  it('cannot call complete_task or am_i_owner', async () => {
    await expect(as(db, 'anon', `select public.am_i_owner()`)).rejects.toThrow(/permission denied/)
    await expect(as(db, 'anon', `select public.complete_task(gen_random_uuid())`)).rejects.toThrow(/permission denied/)
  })
  it('cannot read the owner allow-list', async () => {
    await expect(as(db, 'anon', `select * from private.app_owner`)).rejects.toThrow(/permission denied/)
  })
})

describe('owner account', () => {
  it('is recognised', async () => {
    expect((await as<{ am_i_owner: boolean }>(db, OWNER, `select public.am_i_owner()`))[0].am_i_owner).toBe(true)
  })
  it('can create, read, update and delete its records', async () => {
    const [task] = await as<{ id: string; user_id: string }>(db, OWNER, `insert into public.tasks (title) values ('Owner task') returning *`)
    expect(task.user_id).toBe(OWNER)
    expect(await as(db, OWNER, `select id from public.tasks where id = $1`, [task.id])).toHaveLength(1)
    const upd = await as<{ title: string }>(db, OWNER, `update public.tasks set title = 'Renamed' where id = $1 returning title`, [task.id])
    expect(upd[0].title).toBe('Renamed')
    expect(await as(db, OWNER, `delete from public.tasks where id = $1 returning id`, [task.id])).toHaveLength(1)
  })
  it('cannot create a record under another identity', async () => {
    await expect(as(db, OWNER, `insert into public.tasks (title, user_id) values ('x', '${INTRUDER}')`)).rejects.toThrow(/row-level security/)
  })
  it('cannot change user_id or created_at of an existing record', async () => {
    const [old] = await as<{ made: string }>(db, OWNER, `insert into public.tasks (title, created_at) values ('From a backup', '2026-11-02T01:00:00Z') returning to_char(created_at at time zone 'utc', 'YYYY-MM-DD HH24') as made`)
    expect(old.made).toBe('2026-11-02 01') // a backup brings the day a record was made
    const [t] = await as<{ id: string; created_at: string }>(db, OWNER, `insert into public.tasks (title) values ('Keep owner') returning id, created_at`)
    const [r] = await as<{ user_id: string; created_at: string }>(db, OWNER,
      `update public.tasks set user_id = '${INTRUDER}', created_at = '2000-01-01' where id = $1 returning user_id, created_at`, [t.id])
    expect(r.user_id).toBe(OWNER)
    expect(r.created_at).toEqual(t.created_at)
  })
  it('cannot read the owner allow-list directly', async () => {
    await expect(as(db, OWNER, `select * from private.app_owner`)).rejects.toThrow(/permission denied/)
  })
  it('cannot reference a parent row that belongs to another account', async () => {
    await db.exec(`insert into public.projects (id, user_id, name) values ('10000000-0000-4000-8000-000000000001', '${INTRUDER}', 'Foreign')`)
    await expect(as(db, OWNER, `insert into public.tasks (title, project_id) values ('x', '10000000-0000-4000-8000-000000000001')`))
      .rejects.toThrow(/foreign key/)
  })
})

describe('authenticated but unauthorized account', () => {
  let ownerTask: string
  beforeAll(async () => {
    ownerTask = (await as<{ id: string }>(db, OWNER, `insert into public.tasks (title) values ('Private') returning id`))[0].id
    await as(db, OWNER, `insert into public.user_settings default values`)
  })
  it('is reported as not the owner', async () => {
    expect((await as<{ am_i_owner: boolean }>(db, INTRUDER, `select public.am_i_owner()`))[0].am_i_owner).toBe(false)
  })
  it.each(TABLES)('reads nothing from %s', async t => {
    expect(await as(db, INTRUDER, `select * from public.${t}`)).toHaveLength(0)
  })
  it('cannot create records, even under its own identity', async () => {
    await expect(as(db, INTRUDER, `insert into public.tasks (title) values ('Intruder')`)).rejects.toThrow(/row-level security/)
    await expect(as(db, INTRUDER, `insert into public.inbox_items (content) values ('Intruder')`)).rejects.toThrow(/row-level security/)
    await expect(as(db, INTRUDER, `insert into public.user_settings default values`)).rejects.toThrow(/row-level security/)
  })
  it('cannot update or delete the owner records', async () => {
    expect(await as(db, INTRUDER, `update public.tasks set title = 'pwned' where id = $1 returning id`, [ownerTask])).toHaveLength(0)
    expect(await as(db, INTRUDER, `delete from public.tasks where id = $1 returning id`, [ownerTask])).toHaveLength(0)
    expect((await db.query<{ title: string }>(`select title from public.tasks where id = $1`, [ownerTask])).rows[0].title).toBe('Private')
  })
  it('cannot complete the owner task through the RPC', async () => {
    await expect(as(db, INTRUDER, `select public.complete_task($1)`, [ownerTask])).rejects.toThrow(/task not found/)
  })
  it.each(TABLES)('cannot truncate %s (TRUNCATE ignores row-level security)', async t => {
    await expect(as(db, INTRUDER, `truncate public.${t} cascade`)).rejects.toThrow(/permission denied/)
  })
  it('updates and deletes nothing in any table', async () => {
    for (const t of TABLES) {
      expect(await as(db, INTRUDER, `update public.${t} set user_id = user_id returning user_id`), t).toHaveLength(0)
      expect(await as(db, INTRUDER, `delete from public.${t} returning user_id`), t).toHaveLength(0)
    }
  })
  it('cannot add itself to the allow-list', async () => {
    await expect(as(db, INTRUDER, `insert into private.app_owner (user_id) values ('${INTRUDER}')`)).rejects.toThrow(/permission denied/)
  })
})

describe('owner allow-list', () => {
  it('holds exactly one account', async () => {
    await expect(db.exec(`insert into private.app_owner (user_id) values ('${INTRUDER}')`)).rejects.toThrow(/duplicate key/)
  })
})

describe('complete_task', () => {
  const rec = JSON.stringify({ freq: 'daily', interval: 1 })
  it('is idempotent and creates exactly one next occurrence', async () => {
    const [t] = await as<{ id: string }>(db, OWNER,
      `insert into public.tasks (title, due_date, recurrence) values ('Daily', '2026-12-11', $1) returning id`, [rec])
    const next = (id: string) => JSON.stringify({ id, due_date: '2026-12-12' })
    const [r1] = await as<{ r: { changed: boolean; next: { id: string } | null } }>(db, OWNER,
      `select public.complete_task($1, $2) r`, [t.id, next('20000000-0000-4000-8000-000000000001')])
    expect(r1.r.changed).toBe(true)
    expect(r1.r.next?.id).toBe('20000000-0000-4000-8000-000000000001')
    // Second device completes the same occurrence a moment later, proposing a different next id.
    const [r2] = await as<{ r: { changed: boolean; next: unknown } }>(db, OWNER,
      `select public.complete_task($1, $2) r`, [t.id, next('20000000-0000-4000-8000-000000000002')])
    expect(r2.r.changed).toBe(false)
    expect(r2.r.next).toBeNull()
    const rows = await as(db, OWNER, `select id from public.tasks where series_id = $1 and status <> 'completed'`, [t.id])
    expect(rows).toHaveLength(1)
  })
  it('reports when the requested next occurrence already exists instead of ending the series silently', async () => {
    const [t] = await as<{ id: string }>(db, OWNER,
      `insert into public.tasks (title, due_date, recurrence) values ('Weekly B', '2027-01-04', $1) returning id`, [rec])
    await as(db, OWNER, `update public.tasks set series_id = id where id = $1`, [t.id])
    await as(db, OWNER, `insert into public.tasks (title, due_date, series_id) values ('Weekly B', '2027-01-11', $1)`, [t.id])
    const [r] = await as<{ r: { changed: boolean; next: unknown; next_skipped: boolean } }>(db, OWNER,
      `select public.complete_task($1, $2) as r`, [t.id, JSON.stringify({ due_date: '2027-01-11' })])
    expect(r.r).toMatchObject({ changed: true, next: null, next_skipped: true })
  })
  it('rejects a duplicate occurrence of the same series and day', async () => {
    const [t] = await as<{ id: string }>(db, OWNER,
      `insert into public.tasks (title, due_date, recurrence) values ('Weekly', '2026-12-14', $1) returning id`, [rec])
    await as(db, OWNER, `select public.complete_task($1, $2)`, [t.id, JSON.stringify({ due_date: '2026-12-21' })])
    // A stale client that already lost the race inserts the same occurrence directly.
    await expect(as(db, OWNER, `insert into public.tasks (title, due_date, series_id) values ('Weekly', '2026-12-21', $1)`, [t.id]))
      .rejects.toThrow(/duplicate key/)
  })
  it('completes a non-recurring task without creating anything', async () => {
    const [t] = await as<{ id: string }>(db, OWNER, `insert into public.tasks (title) values ('Once') returning id`)
    const [r] = await as<{ r: { changed: boolean; next: unknown; task: { status: string } } }>(db, OWNER,
      `select public.complete_task($1, $2) r`, [t.id, JSON.stringify({ due_date: '2026-12-12' })])
    expect(r.r.task.status).toBe('completed')
    expect(r.r.next).toBeNull()
  })
})

describe('constraints', () => {
  it('rejects a task with both a date-only and a timed deadline', async () => {
    await expect(as(db, OWNER, `insert into public.tasks (title, due_date, due_at) values ('x', '2026-12-11', now())`)).rejects.toThrow(/check/)
  })
  it('rejects an event whose end precedes its start', async () => {
    await expect(as(db, OWNER, `insert into public.events (title, start_at, end_at) values ('x', now(), now() - interval '1 hour')`))
      .rejects.toThrow(/check/)
  })
  it('requires completed_at exactly when completed', async () => {
    await expect(as(db, OWNER, `insert into public.tasks (title, status) values ('x', 'completed')`)).rejects.toThrow(/check/)
  })
  it('cascades subtasks and requirement detail when a task is deleted', async () => {
    const [p] = await as<{ id: string }>(db, OWNER, `insert into public.tasks (title, kind) values ('Report', 'requirement') returning id`)
    await as(db, OWNER, `insert into public.tasks (title, parent_id) values ('Step', $1)`, [p.id])
    await as(db, OWNER, `insert into public.academic_requirements (task_id) values ($1)`, [p.id])
    await as(db, OWNER, `delete from public.tasks where id = $1`, [p.id])
    expect(await as(db, OWNER, `select 1 from public.tasks where parent_id = $1`, [p.id])).toHaveLength(0)
    expect(await as(db, OWNER, `select 1 from public.academic_requirements where task_id = $1`, [p.id])).toHaveLength(0)
  })
  it('keeps a task when its project is deleted, clearing only project_id', async () => {
    const [pr] = await as<{ id: string }>(db, OWNER, `insert into public.projects (name) values ('P') returning id`)
    const [t] = await as<{ id: string }>(db, OWNER, `insert into public.tasks (title, project_id) values ('T', $1) returning id`, [pr.id])
    await as(db, OWNER, `delete from public.projects where id = $1`, [pr.id])
    const [row] = await as<{ project_id: string | null; user_id: string }>(db, OWNER, `select project_id, user_id from public.tasks where id = $1`, [t.id])
    expect(row).toEqual({ project_id: null, user_id: OWNER })
  })
})

describe('OAuth clients (LifeOS connector)', () => {
  const CLIENT = 'aaaaaaaa-0000-4000-8000-000000000001'
  it.each(TABLES)('an unapproved client reads and writes nothing in %s', async t => {
    expect(await as(db, OWNER, `select * from public.${t}`, [], CLIENT)).toHaveLength(0)
  })
  it('an unapproved client cannot insert, and is not the owner', async () => {
    await expect(as(db, OWNER, `insert into public.tasks (title) values ('x')`, [], CLIENT)).rejects.toThrow(/row-level security/)
    expect((await as<{ am_i_owner: boolean }>(db, OWNER, `select public.am_i_owner()`, [], CLIENT))[0].am_i_owner).toBe(false)
  })
  it('works once approved, only for the owner, and stops when removed', async () => {
    await db.exec(`insert into private.oauth_client values ('${CLIENT}', 'LifeOS connector')`)
    expect(await as(db, OWNER, `insert into public.tasks (title) values ('via connector') returning id`, [], CLIENT)).toHaveLength(1)
    expect(await as(db, INTRUDER, `select * from public.tasks`, [], CLIENT)).toHaveLength(0)
    await db.exec(`delete from private.oauth_client`)
    expect(await as(db, OWNER, `select * from public.tasks`, [], CLIENT)).toHaveLength(0)
  })
  it('cannot read or extend the client list through the API', async () => {
    await expect(as(db, OWNER, `select * from private.oauth_client`)).rejects.toThrow(/permission denied/)
    await expect(as(db, OWNER, `insert into private.oauth_client values ('x', 'x')`)).rejects.toThrow(/permission denied/)
  })
})

describe('goals, habits and focus sessions', () => {
  it('keeps projects and habits when their goal is deleted', async () => {
    const [g] = await as<{ id: string }>(db, OWNER, `insert into public.goals (title) values ('G') returning id`)
    const [p] = await as<{ id: string }>(db, OWNER, `insert into public.projects (name, goal_id) values ('P', $1) returning id`, [g.id])
    await as(db, OWNER, `insert into public.habits (name, goal_id, start_date) values ('H', $1, '2026-12-01')`, [g.id])
    await as(db, OWNER, `delete from public.goals where id = $1`, [g.id])
    expect(await as(db, OWNER, `select goal_id from public.projects where id = $1`, [p.id])).toEqual([{ goal_id: null }])
    expect(await as(db, OWNER, `select goal_id from public.habits where name = 'H'`)).toEqual([{ goal_id: null }])
  })
  it('allows one log per habit and day, and removes logs with the habit', async () => {
    const [h] = await as<{ id: string }>(db, OWNER, `insert into public.habits (name, start_date) values ('Run', '2026-12-01') returning id`)
    await as(db, OWNER, `insert into public.habit_logs (habit_id, log_date) values ($1, '2026-12-02')`, [h.id])
    await expect(as(db, OWNER, `insert into public.habit_logs (habit_id, log_date) values ($1, '2026-12-02')`, [h.id])).rejects.toThrow(/duplicate key/)
    await as(db, OWNER, `delete from public.habits where id = $1`, [h.id])
    expect(await as(db, OWNER, `select 1 from public.habit_logs where habit_id = $1`, [h.id])).toHaveLength(0)
  })
  it('allows one running session at a time', async () => {
    await as(db, OWNER, `insert into public.focus_sessions (started_at) values (now())`)
    await expect(as(db, OWNER, `insert into public.focus_sessions (started_at) values (now())`)).rejects.toThrow(/focus_sessions_one_running/)
    await as(db, OWNER, `update public.focus_sessions set ended_at = now()`)
    await as(db, OWNER, `insert into public.focus_sessions (started_at) values (now())`)
  })
  it('rejects an empty planning window and out-of-range weekdays', async () => {
    await expect(as(db, OWNER, `insert into public.user_settings (plan_start, plan_end) values (600, 600)`)).rejects.toThrow(/user_settings_plan_window/)
    await expect(as(db, OWNER, `insert into public.habits (name, start_date, weekdays) values ('x', '2026-12-01', '{7}')`)).rejects.toThrow(/check constraint/)
  })
})

describe('the code that lets the LifeOS artifact write', () => {
  const CLIENT = 'cccccccc-0000-4000-8000-000000000001'
  const make = (who: string, client?: string) => as<{ c: string }>(db, who, 'select public.new_app_code() c', [], client).then(r => r[0].c)
  const check = (c: string, who = OWNER, client: string | undefined = CLIENT) => as<{ ok: boolean }>(db, who, 'select public.check_app_code($1) ok', [c], client).then(r => r[0].ok)
  beforeAll(async () => { await db.exec(`insert into private.oauth_client values ('${CLIENT}', 'codes')`) })
  it('is offered only once a client is approved, and only to the owner', async () => {
    const ready = (d: typeof db, who: string) => as<{ r: boolean }>(d, who, 'select public.connector_ready() r').then(r => r[0].r)
    expect([await ready(db, OWNER), await ready(db, INTRUDER), await ready(await createDb(), OWNER)]).toEqual([true, false, false])
  }, 60_000)
  it('is created only by the owner on the website, never with a connector token', async () => {
    await expect(make(INTRUDER)).rejects.toThrow(/Only LifeOS on the website/)
    await expect(make(OWNER, CLIENT)).rejects.toThrow(/Only LifeOS on the website/)
    expect(await make(OWNER)).toMatch(/^[0-9a-f]{64}$/)
  })
  it('works for the owner alone, and a new one replaces the old one', async () => {
    const a = await make(OWNER)
    expect([await check(a), await check(`${a}0`), await check(a, INTRUDER), await check(a, OWNER, 'dddddddd-0000-4000-8000-000000000001')]).toEqual([true, false, false, false])
    const b = await make(OWNER)
    expect([await check(a), await check(b)]).toEqual([false, true])
  })
  it('is stored only as a hash that no API role can read', async () => {
    const c = await make(OWNER)
    expect(JSON.stringify((await db.query('select encode(hash, \'hex\') h from private.app_code')).rows)).not.toContain(c)
    await expect(as(db, OWNER, 'select * from private.app_code')).rejects.toThrow(/permission denied/)
    await expect(as(db, 'anon', 'select public.check_app_code(\'x\')')).rejects.toThrow(/permission denied/)
  })
})

describe('supabase/checks/verify-security.sql', () => {
  const run = async (d: typeof db) => (await d.query<{ check: string; ok: boolean }>(readFileSync('supabase/checks/verify-security.sql', 'utf8').replace(/;\s*$/, ''))).rows
  it('says yes to everything on the real migrations', async () => {
    const d = await createDb(), rows = await run(d)
    expect(rows.filter(r => !r.ok)).toEqual([])
    expect(rows.length).toBeGreaterThan(18 * 4)
  }, 60_000)
  it.each([
    ['a new table without protection', 'create table public.extra (id int)'],
    ['a table open to visitors', 'grant select on public.habits to anon'],
    ['a dropped policy', 'drop policy owner_update on public.goals'],
    ['the client list readable by accounts', 'grant select on private.oauth_client to authenticated'],
    ['ownership without the client rule', `create or replace function private.is_owner() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from private.app_owner where user_id = auth.uid()) $$`],
    ['a function open to visitors', 'create function public.oops() returns int language sql as $$ select 1 $$'],
  ])('notices %s', async (_n, sql) => {
    const d = await createDb()
    await d.exec(sql)
    expect((await run(d)).some(r => !r.ok)).toBe(true)
  }, 60_000)
})
