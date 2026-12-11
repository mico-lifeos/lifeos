// Creates the two synthetic test accounts in the DEVELOPMENT project and writes .env.local / .env.live.
// Never run against production. Inputs come from the environment (set by the caller, never printed):
//   DEV_URL, DEV_PUBLISHABLE_KEY, DEV_SECRET_KEY   (the secret key is used in memory only and is not written anywhere)
// Output: .env.local and .env.live (both git-ignored). Prints only account emails and status.
import { createClient } from '@supabase/supabase-js'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const { DEV_URL, DEV_PUBLISHABLE_KEY, DEV_SECRET_KEY } = process.env
if (!DEV_URL || !DEV_PUBLISHABLE_KEY || !DEV_SECRET_KEY) throw new Error('DEV_URL, DEV_PUBLISHABLE_KEY and DEV_SECRET_KEY are required')
if (!DEV_URL.includes('hrnybvfhjdoswpcpgumm')) throw new Error('Refusing: this script only targets lifeos-dev')

const admin = createClient(DEV_URL, DEV_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const existing = existsSync('.env.live') ? Object.fromEntries(readFileSync('.env.live', 'utf8').split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) : {}
const pw = () => randomBytes(24).toString('base64url')

async function ensure(email, password) {
  const { data: list, error: le } = await admin.auth.admin.listUsers({ perPage: 200 })
  if (le) throw le
  const found = list.users.find(u => u.email === email)
  if (found) {
    const { error } = await admin.auth.admin.updateUserById(found.id, { password, email_confirm: true })
    if (error) throw error
    return { id: found.id, status: 'exists, password reset' }
  }
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  return { id: data.user.id, status: 'created' }
}

const owner = { email: 'lifeos-owner@example.com', password: existing.LIFEOS_LIVE_OWNER_PASSWORD || pw() }
const intruder = { email: 'lifeos-intruder@example.com', password: existing.LIFEOS_LIVE_INTRUDER_PASSWORD || pw() }
const o = await ensure(owner.email, owner.password)
const i = await ensure(intruder.email, intruder.password)
console.log(`owner ${owner.email}: ${o.status} (id ${o.id})`)
console.log(`intruder ${intruder.email}: ${i.status} (id ${i.id})`)

writeFileSync('.env.local', `# lifeos-dev (synthetic data only). Public values; never put a secret key here.\nVITE_SUPABASE_URL=${DEV_URL}\nVITE_SUPABASE_PUBLISHABLE_KEY=${DEV_PUBLISHABLE_KEY}\n`)
writeFileSync('.env.live', [
  '# Live tests against lifeos-dev only. Synthetic accounts. Git-ignored; do not copy elsewhere.',
  'LIFEOS_LIVE=dev', `LIFEOS_LIVE_URL=${DEV_URL}`, `LIFEOS_LIVE_KEY=${DEV_PUBLISHABLE_KEY}`,
  `LIFEOS_LIVE_OWNER_EMAIL=${owner.email}`, `LIFEOS_LIVE_OWNER_PASSWORD=${owner.password}`,
  `LIFEOS_LIVE_INTRUDER_EMAIL=${intruder.email}`, `LIFEOS_LIVE_INTRUDER_PASSWORD=${intruder.password}`,
  'LIFEOS_LIVE_EXPECT_SIGNUP_DISABLED=1', '',
].join('\n'))
console.log('wrote .env.local and .env.live')
