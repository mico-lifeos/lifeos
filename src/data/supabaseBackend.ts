import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { DEFAULTS } from '../domain/defaults'
import { KEY, type TableName } from '../domain/types'
import { AuthError, ConflictError, type Backend, type CompleteResult, type Row, type Session } from './backend'

const PAGE = 1000 // PostgREST max_rows default
// Added in 0.2.0, 0.3.0 and 4.0. Until the database has those updates, these tables read as empty and unset values of these columns are left out,
// so a release in the wrong order cannot break what worked before. A value that would be lost is refused with a clear message.
const ADDED: TableName[] = ['goals', 'habits', 'habit_logs', 'focus_sessions', 'activity', 'notes', 'money_entries', 'money_budgets', 'syllabi', 'source_items', 'source_state', 'briefings']
const ADDED_COLUMNS: Partial<Record<TableName, string[]>> = { projects: ['goal_id'], subjects: ['objectives', 'sort_order'], study_topics: ['sort_order'], user_settings: ['plan_start', 'plan_end', 'default_estimate', 'today_layout', 'assistant_auto', 'currency', 'daily_limit', 'brief'] }
const OUTDATED = 'The LifeOS database still needs its latest update for this.'
const unset = (t: TableName, c: string, v: unknown) => v === undefined || JSON.stringify(v ?? null) === JSON.stringify((DEFAULTS[t] as Record<string, unknown>)[c] ?? null)
/** The same rows without columns this database does not have yet; null when that would lose something. */
export function withoutAdded(t: TableName, rows: Record<string, unknown>[]): Record<string, unknown>[] | null {
  const cols = ADDED_COLUMNS[t] ?? []
  if (!cols.length || rows.some(r => cols.some(c => !unset(t, c, r[c])))) return null
  return rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !cols.includes(k))))
}

function fail(error: { message: string; code?: string } | null): never | void {
  if (!error) return
  const e = new Error(error.message) as Error & { code?: string }
  e.code = error.code
  throw e
}

export function supabaseBackend(url: string, publishableKey: string): Backend {
  const sb: SupabaseClient = createClient(url, publishableKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  })
  // Untyped table access: row shapes are enforced by domain types + database constraints.
  const from = (t: TableName) => sb.from(t as string)
  /** Asks the server part (src/server). Its own sentence is shown when it has one. */
  async function server<T>(what: string, body: object = {}): Promise<T> {
    const { data, error } = await sb.functions.invoke(`google/${what}`, { body })
    if (error) throw new Error((await (error.context as Response | undefined)?.json?.().catch(() => null))?.error ?? 'The server part of LifeOS did not answer. Try again in a few minutes.')
    return data as T
  }
  const pk = (t: TableName): string => KEY[t]
  type Answer = { data: unknown; error: { message: string; code?: string } | null }
  /** Sends rows; when the database does not know a new column, sends them once more without it. */
  async function send(t: TableName, rows: Record<string, unknown>[], op: (rows: Record<string, unknown>[]) => PromiseLike<Answer>): Promise<Answer> {
    const r = await op(rows)
    if (r.error?.code === 'PGRST205' && ADDED.includes(t)) throw new Error(OUTDATED)
    if (r.error?.code !== 'PGRST204') return r
    const less = withoutAdded(t, rows)
    if (!less) throw new Error(OUTDATED)
    return op(less)
  }
  const toSession = (s: { user: { id: string; email?: string } } | null): Session | null =>
    s ? { userId: s.user.id, email: s.user.email ?? null } : null

  return {
    kind: 'supabase',
    accounts: true,
    async getSession() {
      const { data, error } = await sb.auth.getSession()
      fail(error)
      return toSession(data.session)
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((event, s) => cb(event, toSession(s)))
      return () => data.subscription.unsubscribe()
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password })
      if (error) throw new AuthError(error.message === 'Invalid login credentials' ? 'Incorrect email or password.' : error.message)
    },
    async signOut() {
      // 'local' clears this device's session even when the network is down.
      await sb.auth.signOut({ scope: 'local' })
    },
    async sendPasswordReset(email, redirectTo) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo })
      // Supabase's built-in sender allows 2 emails per hour per project.
      if (error?.code === 'over_email_send_rate_limit') throw new AuthError('Too many emails were sent recently. Wait an hour, then try again.')
      if (error) throw new AuthError(error.message)
    },
    async updatePassword(password) {
      const { error } = await sb.auth.updateUser({ password })
      if (error) throw new AuthError(error.message)
    },
    consent: {
      async details(id) {
        const { data, error } = await sb.auth.oauth.getAuthorizationDetails(id)
        if (error || !data) throw new Error('This request has expired or was already used. Start again from Claude.')
        return 'authorization_id' in data ? { client: data.client.name, redirectUri: data.redirect_uri } : { redirect: data.redirect_url }
      },
      async decide(id, approve) {
        const { data, error } = await (approve ? sb.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true }) : sb.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true }))
        if (error || !data) throw new Error(error?.message ?? 'No answer from the server.')
        return data.redirect_url
      },
    },
    google: {
      ready: () => server<{ ready: boolean }>('ready').then(r => r.ready === true, () => false),
      refresh: () => server('refresh'),
      async connect(source, account) {
        const { url } = await server<{ url: string }>('connect', { source, account })
        if (new URL(url).origin !== 'https://accounts.google.com') throw new Error('The server part of LifeOS gave a wrong address. Nothing was opened.')
        location.assign(url)
      },
      disconnect: (source, account) => server('disconnect', { source, account }),
    },
    appCode: {
      async available() { return (await sb.rpc('connector_ready')).data === true },
      async create() { const { data, error } = await sb.rpc('new_app_code'); fail(error); return data as string },
    },
    async isOwner() {
      const { data, error } = await sb.rpc('am_i_owner')
      fail(error)
      return data === true
    },
    async list<T extends TableName>(table: T) {
      const out: Row<T>[] = []
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await from(table).select('*').order(pk(table)).range(offset, offset + PAGE - 1)
        if (error?.code === 'PGRST205' && ADDED.includes(table)) return out
        fail(error)
        out.push(...((data ?? []) as Row<T>[]))
        if (!data || data.length < PAGE) return out
      }
    },
    async insert<T extends TableName>(table: T, rows: Partial<Row<T>>[]) {
      if (!rows.length) return []
      const { data, error } = await send(table, rows as Record<string, unknown>[], r => from(table).insert(r as never).select('*'))
      fail(error)
      return data as Row<T>[]
    },
    async update<T extends TableName>(table: T, key: string, patch: Partial<Row<T>>, expected?: string) {
      const { data, error } = await send(table, [patch as Record<string, unknown>], ([p]) => {
        const q = from(table).update(p as never).eq(pk(table), key)
        return (expected ? q.eq('updated_at', expected) : q).select('*')
      }) as { data: Row<T>[] | null; error: Answer['error'] }
      fail(error)
      if (!data?.length) {
        const { data: cur, error: e2 } = await from(table).select('*').eq(pk(table), key).maybeSingle()
        fail(e2)
        throw new ConflictError(cur)
      }
      return data[0]
    },
    async refuses(rows) {
      for (const t of ADDED) if (rows[t]?.length && (await from(t).select(pk(t)).limit(1)).error?.code === 'PGRST205') return OUTDATED
      for (const t of Object.keys(ADDED_COLUMNS) as TableName[]) {
        const wanted = rows[t]
        if (wanted?.length && !withoutAdded(t, wanted) && (await from(t).select(ADDED_COLUMNS[t]!.join(',')).limit(1)).error) return OUTDATED
      }
      return null
    },
    async remove(table, keys) {
      if (!keys.length) return
      const { error } = await from(table).delete().in(pk(table), keys)
      fail(error)
    },
    async completeTask(id, next) {
      const { data, error } = await sb.rpc('complete_task', { p_id: id, p_next: next })
      fail(error)
      return data as CompleteResult
    },
  }
}
