// The server part as an HTTP handler. Supabase Edge Functions run it bundled (scripts/build-connector.mjs); the tests run it in Node.
//   run         the schedule, with the key that can start the morning run and nothing else
//   callback    Google sending the owner back after the question; bound to the owner by a one-time mark
//   ready, connect, disconnect, refresh    the website, with the owner's own sign-in
import { withSupabase } from '@supabase/server'
import type { Db } from '../connector/server'
import { stateId } from '../domain/sources'
import type { Service } from '../platform'
import { GoogleError, google } from './google'
import { containersNow, morningRun, ownRows, readAll, readSource, settingsOf, type Keys, type Part } from './run'

export interface Env { url: string; site: string; id: string; secret: string; http?: typeof fetch; now?: () => Date; wait?: (ms: number) => Promise<unknown>; log?: (line: string) => void }
interface Caller { supabase: Db; supabaseAdmin: Db; authMode: string; userClaims: { id: string } | null; jwtClaims: object | null }
const json = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const PATIENCE = 60_000 // of the 150 seconds a run may last
/** Ending a sign-in at Google ends everything the same Google account gave LifeOS. So long as the other source uses this account, only its own key goes. */
async function end({ keys, google }: Part, source: Service, account: string, key: string | null) {
  const shared = !!await keys.read(source === 'google_calendar' ? 'google_classroom' : 'google_calendar', account), ended = !key || (!shared && await google.revoke(key))
  await keys.drop(source, account)
  return { ended, shared }
}

const keysOf = (sb: Db, owner: string): Keys => {
  const call = async (fn: string, source: Service, account: string, more = {}) => { const { data, error } = await sb.rpc(fn, { p_owner: owner, p_source: source, p_account: account, ...more }); if (error) throw Object.assign(new Error(error.message), { code: error.code }); return data }
  return { read: (s, a) => call('source_key_read', s, a) as Promise<string | null>, keep: (s, a, key) => call('source_key_keep', s, a, { p_key: key }) as Promise<never>, drop: (s, a) => call('source_key_drop', s, a) as Promise<never> }
}

export async function serve(req: Request, who: Caller, env: Env): Promise<Response> {
  const url = new URL(req.url), what = url.pathname.split('/').pop() ?? '', admin = () => who.supabaseAdmin, now = env.now ?? (() => new Date()), log = env.log ?? console.log, began = Date.now()
  const partOf = (owner: string): Part => ({ rows: ownRows(admin(), owner), keys: keysOf(admin(), owner), now, google: google({ ...env, redirect: `${env.url}/functions/v1/google/callback`, until: AbortSignal.timeout(PATIENCE) }) })
  /** Kinds of outcome and numbers only: no titles, names, addresses or answers. */
  const note = (did: string, more: object = {}) => log(JSON.stringify({ at: now().toISOString(), what, did, ...more, ms: Date.now() - began }))
  const set = !!(env.id && env.secret && env.site)
  try {
    if (what === 'callback' && req.method === 'GET') {
      const back = (said: string, why = '') => { note(said, why ? { why } : {}); return new Response(null, { status: 303, headers: { Location: `${env.site}#/settings?part=connections&connected=${said}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } }) }
      const { data } = set ? await admin().rpc('source_signin_finish', { p_state: url.searchParams.get('state') ?? '' }) : { data: null }, code = url.searchParams.get('code')
      if (!data) return back('late')
      if (!code) return back('refused') // the owner said no, or the school does not allow it
      const { owner, source, account } = data as { owner: string; source: Service; account: string }, part = partOf(owner), id = stateId(source, account)
      let key = ''
      try {
        const given = await part.google.exchange(code), listed = (key = given.key, await part.google.list(source, given.token)), old = (await part.rows.list('source_state')).find(s => s.id === id)
        const containers = containersNow(old ?? { source, containers: [] }, listed), state = { containers, enabled: true, status: 'never' as const, error: null }
        await part.keys.keep(source, account, key)
        const s = old ? await part.rows.update('source_state', id, state) : (await part.rows.insert('source_state', [{ id, source, account, ...state }]))[0]
        await readSource(part, s, (await settingsOf(part.rows)).timezone)
        return back(source)
      } catch (e) {
        if (key) await end(part, source, account, key).catch(() => {}) // nothing is kept of a sign-in that did not work
        return back(e instanceof GoogleError && e.problem === 'refused' ? 'refused' : 'failed', e instanceof GoogleError ? e.code : 'database')
      }
    }
    if (req.method !== 'POST') return json({ error: 'Not found.' }, 404)
    if (what === 'run') {
      const { data: owner } = await admin().rpc('run_owner', { p_key: req.headers.get('x-lifeos-run') ?? '' })
      if (!owner) { note('refused'); return json({ error: 'Not allowed.' }, 401) }
      const done = await morningRun(partOf(owner as unknown as string))
      if (done.did !== 'nothing') note(done.did, { tries: done.tries })
      return json(done)
    }
    // From here on only the owner, signed in on the website. A token of the Claude connector carries a client_id and is not enough.
    const owner = who.authMode === 'user' && !(who.jwtClaims as { client_id?: string } | null)?.client_id && who.userClaims?.id
    if (!owner || (await who.supabase.rpc('am_i_owner')).data !== true) return json({ error: 'Not allowed.' }, 401)
    if (what === 'ready') return json({ ready: set })
    if (!set) return json({ error: 'The Google part is not set up.' }, 503)
    const part = partOf(owner)
    if (what === 'refresh') { await readAll(part, (await settingsOf(part.rows)).timezone); note('done'); return json({ done: true }) }
    const { source, account: name } = await req.json().catch(() => ({})) as { source?: Service; account?: string }, account = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : ''
    if ((source !== 'google_calendar' && source !== 'google_classroom') || !account || account.length > 60 || account.includes('@')) return json({ error: 'Give this account a short name, not its address.' }, 400)
    if (what === 'connect') {
      const mark = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('')
      const { error } = await admin().rpc('source_signin_start', { p_owner: owner, p_source: source, p_account: account, p_state: mark })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return json({ url: part.google.page(source, mark) })
    }
    if (what === 'disconnect') {
      const done = await end(part, source, account, await part.keys.read(source, account))
      note('done')
      return json(done)
    }
    return json({ error: 'Not found.' }, 404)
  } catch (e) {
    note('failed', { why: String((e as { code?: string }).code ?? 'unknown').slice(0, 60) })
    return json({ error: 'LifeOS could not do this now. Nothing was changed.' }, 500)
  }
}

/** Without a token only `run` and `callback` answer; with a wrong one nothing does. */
export const handlerFor = (env: Env) => withSupabase({ auth: ['user', 'none'] }, (req, ctx) => serve(req, ctx as unknown as Caller, env))
