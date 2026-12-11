// Live checks against the *development* Supabase project (lifeos-dev) with two real, synthetic accounts.
// Skipped unless LIFEOS_LIVE=dev. Never point this at the production project: it creates and deletes rows.
//
// Required environment (put them in .env.live, which is git-ignored, and load it in your shell):
//   LIFEOS_LIVE=dev
//   LIFEOS_LIVE_URL, LIFEOS_LIVE_KEY              lifeos-dev URL and publishable key
//   LIFEOS_LIVE_OWNER_EMAIL, LIFEOS_LIVE_OWNER_PASSWORD        the account listed in private.app_owner
//   LIFEOS_LIVE_INTRUDER_EMAIL, LIFEOS_LIVE_INTRUDER_PASSWORD  any other confirmed account
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const env = process.env
const enabled = env.LIFEOS_LIVE === 'dev'
const TAG = `live-test-${Date.now().toString(36)}`

function client() {
  return createClient(env.LIFEOS_LIVE_URL!, env.LIFEOS_LIVE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
}
async function signedIn(email: string, password: string) {
  const c = client()
  const { error } = await c.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`sign-in failed for a test account: ${error.message}`)
  return c
}

describe.skipIf(!enabled)('live: lifeos-dev', () => {
  let owner: SupabaseClient, ownerB: SupabaseClient, intruder: SupabaseClient
  const anon = enabled ? client() : (null as never)

  beforeAll(async () => {
    owner = await signedIn(env.LIFEOS_LIVE_OWNER_EMAIL!, env.LIFEOS_LIVE_OWNER_PASSWORD!)
    ownerB = await signedIn(env.LIFEOS_LIVE_OWNER_EMAIL!, env.LIFEOS_LIVE_OWNER_PASSWORD!) // second, independent session
    intruder = await signedIn(env.LIFEOS_LIVE_INTRUDER_EMAIL!, env.LIFEOS_LIVE_INTRUDER_PASSWORD!)
  })
  afterAll(async () => {
    if (!owner) return
    await owner.from('tasks').delete().like('title', `${TAG}%`)
    await Promise.all([owner, ownerB, intruder].map(c => c?.auth.signOut({ scope: 'local' })))
  })

  it('owner check: owner yes, intruder no', async () => {
    expect((await owner.rpc('am_i_owner')).data).toBe(true)
    expect((await intruder.rpc('am_i_owner')).data).toBe(false)
  })

  it('anon and intruder can neither read nor write', async () => {
    const mine = await owner.from('tasks').insert({ title: `${TAG} private` }).select('id').single()
    expect(mine.error).toBeNull()
    for (const c of [anon, intruder]) {
      const r = await c.from('tasks').select('id').eq('id', mine.data!.id)
      expect(r.data ?? []).toHaveLength(0)
      const w = await c.from('tasks').insert({ title: `${TAG} intruder` })
      expect(w.error).not.toBeNull()
      const u = await c.from('tasks').update({ title: 'hacked' }).eq('id', mine.data!.id).select('id')
      expect(u.data ?? []).toHaveLength(0)
      const d = await c.from('tasks').delete().eq('id', mine.data!.id).select('id')
      expect(d.data ?? []).toHaveLength(0)
    }
    const still = await owner.from('tasks').select('title').eq('id', mine.data!.id).single()
    expect(still.data!.title).toBe(`${TAG} private`)
  })

  const TABLES = ['user_settings', 'categories', 'terms', 'subjects', 'grading_categories', 'study_topics', 'projects',
    'milestones', 'tasks', 'academic_requirements', 'assessments', 'events', 'inbox_items']

  it('anon gets a permission error (not just an empty list) on every table and RPC', async () => {
    for (const t of TABLES) {
      const r = await anon.from(t).select('*').limit(1)
      expect(r.error?.code, t).toBe('42501')
    }
    expect((await anon.rpc('am_i_owner')).error).not.toBeNull()
    expect((await anon.rpc('complete_task', { p_id: crypto.randomUUID() })).error).not.toBeNull()
  })

  it('intruder reads nothing and can insert into no table', async () => {
    for (const t of TABLES) {
      const r = await intruder.from(t).select('*').limit(5)
      expect(r.error, t).toBeNull()
      expect(r.data, t).toHaveLength(0)
    }
    const inserts: [string, object][] = [['user_settings', {}], ['categories', { name: 'x' }], ['terms', { name: 'x' }],
      ['subjects', { name: 'x' }], ['projects', { name: 'x' }], ['tasks', { title: 'x' }], ['events', { title: 'x', all_day: true, start_date: '2031-01-01', end_date: '2031-01-01' }],
      ['inbox_items', { content: 'x' }]]
    for (const [t, row] of inserts) expect((await intruder.from(t).insert(row)).error?.code, t).toBe('42501')
  })

  it('the allow-list is not reachable through the API', async () => {
    for (const c of [anon, intruder, owner]) {
      const r = await c.schema('private' as never).from('app_owner').select('*')
      expect(r.error, 'private schema must not be exposed').not.toBeNull()
    }
  })

  it('intruder cannot complete the owner task through the RPC', async () => {
    const { data: t } = await owner.from('tasks').insert({ title: `${TAG} rpc target` }).select('id').single()
    const r = await intruder.rpc('complete_task', { p_id: t!.id })
    expect(r.error).not.toBeNull()
    const after = await owner.from('tasks').select('status').eq('id', t!.id).single()
    expect(after.data!.status).toBe('todo')
  })

  it('stale update is rejected (conflict), fresh update succeeds', async () => {
    const { data: t } = await owner.from('tasks').insert({ title: `${TAG} conflict` }).select('*').single()
    const first = await ownerB.from('tasks').update({ title: `${TAG} conflict B` }).eq('id', t!.id).eq('updated_at', t!.updated_at).select('*')
    expect(first.data).toHaveLength(1)
    const stale = await owner.from('tasks').update({ title: `${TAG} conflict A` }).eq('id', t!.id).eq('updated_at', t!.updated_at).select('*')
    expect(stale.data).toHaveLength(0) // the app turns this into "changed on another device"
    const fresh = await owner.from('tasks').update({ title: `${TAG} conflict A` }).eq('id', t!.id).eq('updated_at', first.data![0].updated_at).select('*')
    expect(fresh.data).toHaveLength(1)
  })

  it('concurrent completion of a recurring task creates exactly one next occurrence', async () => {
    const series = crypto.randomUUID()
    const rule = { freq: 'weekly', interval: 1 }
    const { data: t } = await owner.from('tasks')
      .insert({ title: `${TAG} weekly`, due_date: '2031-01-06', recurrence: rule, series_id: series }).select('*').single()
    const next = (id: string) => ({ id, title: `${TAG} weekly`, due_date: '2031-01-13', recurrence: rule, series_id: series })
    const [a, b] = await Promise.all([
      owner.rpc('complete_task', { p_id: t!.id, p_next: next(crypto.randomUUID()) }),
      ownerB.rpc('complete_task', { p_id: t!.id, p_next: next(crypto.randomUUID()) }),
    ])
    // One call wins; the other is a no-op or is rejected by the unique occurrence index. Neither duplicates.
    expect([a, b].filter(r => !r.error && (r.data as { changed?: boolean })?.changed)).toHaveLength(1)
    const rows = await owner.from('tasks').select('status,due_date').eq('series_id', series).order('due_date')
    expect(rows.data).toEqual([{ status: 'completed', due_date: '2031-01-06' }, { status: 'todo', due_date: '2031-01-13' }])
  })

  it('failed write leaves no partial data (constraint violation)', async () => {
    const bad = await owner.from('tasks').insert({ title: `${TAG} bad`, due_date: '2031-01-01', due_at: '2031-01-01T00:00:00Z' })
    expect(bad.error).not.toBeNull() // due_date and due_at are mutually exclusive
    const rows = await owner.from('tasks').select('id').eq('title', `${TAG} bad`)
    expect(rows.data).toHaveLength(0)
  })

  it('public sign-up is disabled on this project (expected only once configured like production)', async () => {
    if (env.LIFEOS_LIVE_EXPECT_SIGNUP_DISABLED !== '1') return
    const r = await client().auth.signUp({ email: `nobody+${TAG}@example.com`, password: crypto.randomUUID() })
    expect(r.error).not.toBeNull()
  })
})
