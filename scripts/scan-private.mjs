// Fails if files that would be committed contain private data or secrets. Usage: node scripts/scan-private.mjs [dir...]
// Extend PRIVATE_PATTERNS locally via the LIFEOS_PRIVATE_TERMS env var (comma-separated), never by editing in names.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SKIP = new Set(['node_modules', 'test-results', 'playwright-report', '.git', 'coverage'])
const patterns = [
  /sb_secret_[A-Za-z0-9]/, /service_role"?\s*[:=]\s*["']ey/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /[A-Za-z]:\\Users\\/, /\/Users\/[a-z]/i, /@gmail\.com/i, /ghp_[A-Za-z0-9]{20}/, /github_pat_[A-Za-z0-9_]{20}/,
  ...(process.env.LIFEOS_PRIVATE_TERMS ?? '').split(',').filter(Boolean).map(t => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')),
]
let hits = 0
function walk(dir) {
  for (const f of readdirSync(dir)) {
    if (SKIP.has(f)) continue
    const p = join(dir, f)
    const st = statSync(p)
    if (st.isDirectory()) { walk(p); continue }
    if (st.size > 5e6 || /\.(png|ico|webp|jpg|tsbuildinfo|zip)$/i.test(f)) continue
    const s = readFileSync(p, 'utf8')
    for (const r of patterns) { const m = s.match(r); if (m) { hits++; console.log(`${p}: ${m[0]}`) } }
  }
}
for (const d of process.argv.slice(2).length ? process.argv.slice(2) : ['.']) walk(d)
if (hits) { console.error(`${hits} private-looking value(s) found`); process.exit(1) }
console.log('scan clean')
