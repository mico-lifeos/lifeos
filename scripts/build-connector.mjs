// Bundles the LifeOS connector for Supabase Edge Functions into supabase/functions/lifeos/index.js.
// LifeOS's own code goes in; the npm libraries stay external and are pinned in supabase/functions/lifeos/deno.json.
import { build } from 'vite'
import { readFileSync, statSync } from 'node:fs'

const out = 'supabase/functions/lifeos', external = Object.keys(JSON.parse(readFileSync(`${out}/deno.json`, 'utf8')).imports)
await build({ configFile: false, logLevel: 'warn', publicDir: false, build: { outDir: out, emptyOutDir: false, target: 'es2022', minify: false, ssr: 'src/connector/edge.ts', rollupOptions: { external, output: { entryFileNames: 'index.js', format: 'es' } } }, ssr: { noExternal: true, external } })
const code = readFileSync(`${out}/index.js`, 'utf8')
const missing = [...code.matchAll(/^import .* from ["']([^"']+)["']/gm)].map(m => m[1]).filter(x => !external.includes(x))
if (missing.length) throw new Error(`Not pinned in deno.json: ${missing.join(', ')}`)
if (/service_role|sb_secret_/.test(code)) throw new Error('A secret-looking value is in the bundle.')
console.log(`connector: ${Math.round(statSync(`${out}/index.js`).size / 1024)} kB, imports ${external.join(', ')}`)
