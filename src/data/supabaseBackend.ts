import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { KEY, type TableName } from '../domain/types'
import { AuthError, ConflictError, type Backend, type CompleteResult, type Row, type Session } from './backend'

const PAGE = 1000 // PostgREST max_rows default
const ADDED: TableName[] = ['goals', 'habits', 'habit_logs', 'focus_sessions', 'activity']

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
  const pk = (t: TableName): string => KEY[t]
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
    async isOwner() {
      const { data, error } = await sb.rpc('am_i_owner')
      fail(error)
      return data === true
    },
    async list<T extends TableName>(table: T) {
      const out: Row<T>[] = []
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await from(table).select('*').order(pk(table)).range(offset, offset + PAGE - 1)
        // Tables added in 0.2.0 read as empty until their migration is applied, so a mistimed release never blocks the app.
        if (error?.code === 'PGRST205' && ADDED.includes(table)) return out
        fail(error)
        out.push(...((data ?? []) as Row<T>[]))
        if (!data || data.length < PAGE) return out
      }
    },
    async insert<T extends TableName>(table: T, rows: Partial<Row<T>>[]) {
      if (!rows.length) return []
      const { data, error } = await from(table).insert(rows as never).select('*')
      fail(error)
      return data as Row<T>[]
    },
    async update<T extends TableName>(table: T, key: string, patch: Partial<Row<T>>, expected?: string) {
      let q = from(table).update(patch as never).eq(pk(table), key)
      if (expected) q = q.eq('updated_at', expected)
      const { data, error } = await q.select('*')
      fail(error)
      if (!data?.length) {
        const { data: cur, error: e2 } = await from(table).select('*').eq(pk(table), key).maybeSingle()
        fail(e2)
        throw new ConflictError(cur)
      }
      return data[0] as Row<T>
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
