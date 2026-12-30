// The same handler that Supabase runs, with real tokens: who gets in, and with whose rights the database is asked.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { OWNER } from '../db/harness'

const SECRET = ['sb', 'secret', 'test'].join('_'), asked: { url: string; auth: string; key: string }[] = []
let handler: (r: Request) => Promise<Response>, token: (key?: CryptoKey) => Promise<string>, other: CryptoKey
beforeAll(async () => {
  const good = await generateKeyPair('ES256', { extractable: true })
  other = (await generateKeyPair('ES256')).privateKey
  Object.assign(process.env, { SUPABASE_URL: 'https://ref.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: SECRET, SUPABASE_JWKS: JSON.stringify({ keys: [{ ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' }] }) })
  token = (key = good.privateKey) => new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject(OWNER).setIssuer('https://ref.supabase.co/auth/v1').setAudience('authenticated').setIssuedAt().setExpirationTime('5m').sign(key)
  vi.stubGlobal('fetch', async (input: string | Request, init: RequestInit = {}) => {
    const r = new Request(input, init)
    asked.push({ url: r.url.replace('https://ref.supabase.co/rest/v1/', ''), auth: r.headers.get('authorization') ?? '', key: r.headers.get('apikey') ?? '' })
    return Response.json(r.url.endsWith('am_i_owner') ? true : null)
  })
  handler = (await import('../../src/server/http')).handlerFor({ url: 'https://ref.supabase.co', site: 'https://site.example.test/lifeos/', id: '', secret: '', log: () => {} })
})
afterAll(() => vi.unstubAllGlobals())
const call = async (path: string, headers: Record<string, string> = {}, method = 'POST') => { asked.length = 0; return handler(new Request(`https://ref.supabase.co/functions/v1/google/${path}`, { method, headers })) }

describe('the function on Supabase', () => {
  it('asks the database about the run key with the server’s own rights, and turns a wrong key away', async () => {
    expect((await call('run', { 'x-lifeos-run': 'wrong' })).status).toBe(401)
    expect(asked).toEqual([{ url: 'rpc/run_owner', auth: expect.not.stringContaining('eyJ'), key: SECRET }])
  })
  it('asks whether you are the owner with your own rights, never with the server’s', async () => {
    const mine = await token()
    const res = await call('ready', { authorization: `Bearer ${mine}` })
    expect(await res.json()).toEqual({ ready: false }) // no Google client is set up here
    expect(asked).toEqual([{ url: 'rpc/am_i_owner', auth: `Bearer ${mine}`, key: 'sb_publishable_test' }])
  })
  it('turns a forged token away before anything is asked, and a visitor without one', async () => {
    expect((await call('ready', { authorization: `Bearer ${await token(other)}` })).status).toBe(401)
    expect(asked).toEqual([])
    expect((await call('refresh')).status).toBe(401)
    expect(asked).toEqual([])
  })
  it('sends Google’s answer back to Settings when nothing was asked for', async () => {
    const res = await call('callback?state=guess&code=guess', {}, 'GET')
    expect([res.status, res.headers.get('location')]).toEqual([303, 'https://site.example.test/lifeos/#/settings?part=connections&connected=late'])
  })
  it('lets the website ask across addresses', async () => {
    const res = await call('connect', { origin: 'https://site.example.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, apikey, content-type, x-client-info' }, 'OPTIONS')
    expect(res.ok).toBe(true)
    for (const h of ['authorization', 'apikey', 'content-type', 'x-client-info']) expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain(h)
  })
})
