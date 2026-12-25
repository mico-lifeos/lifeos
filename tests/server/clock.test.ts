// The morning run by the real clock, over real HTTP: a stand-in for the schedule asks every five seconds, and the briefing is due at the next full minute.
// Takes up to 80 seconds, so it runs only when asked for: PROVE_RUN=1 npx vitest run tests/server/clock
// What it cannot show is Supabase's own schedule on a real morning.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { localMinutes } from '../../src/domain/dates'
import { serve } from '../../src/server/http'
import { pgClient } from '../connector/pg'
import { createDb, OWNER } from '../db/harness'
import { fakeGoogle } from './google'

it.runIf(process.env.PROVE_RUN)('makes exactly one briefing, at its minute', async () => {
  const db = await createDb(), g = fakeGoogle(), log: string[] = [], KEY = 'made-up-run-key-made-up-run-key-made'
  await db.query(`select vault.create_secret($1, 'lifeos_run_key')`, [KEY])
  const due = new Date(Math.ceil((Date.now() + 8_000) / 60_000) * 60_000) // at least eight seconds away, so that some starts come too early
  await db.query(`insert into public.user_settings (user_id, timezone, brief) values ($1, 'Asia/Manila', $2)`, [OWNER, { on: true, at: localMinutes(due, 'Asia/Manila'), notify: false, quiet: null }])
  await db.exec(`insert into public.tasks (user_id, title) values ('${OWNER}', 'Plate 5')`)
  const server = createServer(async (req, res) => {
    const answer = await serve(new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers as Record<string, string> }), { supabase: pgClient(db, 'anon'), supabaseAdmin: pgClient(db, 'server'), authMode: 'none', userClaims: null, jwtClaims: null },
      { url: 'http://localhost', site: 'http://localhost/', id: 'made-up-id', secret: 'made-up-client', http: g.http, log: l => log.push(l) })
    res.writeHead(answer.status, { 'content-type': 'application/json' }).end(await answer.text())
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/functions/v1/google/run`, said: { t: string; did: string }[] = []
  const start = async () => said.push({ t: new Date().toISOString().slice(11, 19), did: (await (await fetch(at, { method: 'POST', headers: { 'x-lifeos-run': KEY } })).json()).did })
  while (Date.now() < +due + 16_000) { await start(); await new Promise(r => setTimeout(r, 5_000)) }
  server.close()
  const rows = (await db.query<{ made_by: string; state: string; tries: number; made_at: Date }>('select * from public.briefings')).rows
  console.log(`due ${due.toISOString().slice(11, 19)} UTC; made ${rows[0]?.made_at.toISOString().slice(11, 19)}; starts: ${said.map(s => `${s.t} ${s.did}`).join(', ')}`)
  expect(rows).toMatchObject([{ made_by: 'schedule', state: 'ready', tries: 1 }])
  expect(+rows[0].made_at).toBeGreaterThanOrEqual(+due)
  expect(+rows[0].made_at).toBeLessThan(+due + 10_000)
  expect(said.filter(s => s.did === 'ready')).toHaveLength(1)
  expect(said.filter(s => s.did === 'nothing').length).toBeGreaterThanOrEqual(3)
}, 120_000)
