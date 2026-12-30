// Bundles the two Supabase Edge Functions into supabase/functions/<name>/index.js: `lifeos`, the connector for Claude, and `google`, which reads Google and makes the morning briefing.
// LifeOS's own code goes in; the npm libraries stay external and are pinned in supabase/functions/<name>/deno.json.
import { build } from 'vite'
import { readFileSync, statSync } from 'node:fs'

for (const [name, ssr] of [['lifeos', 'src/connector/edge.ts'], ['google', 'src/server/edge.ts']]) {
  const out = `supabase/functions/${name}`, external = Object.keys(JSON.parse(readFileSync(`${out}/deno.json`, 'utf8')).imports)
  await build({ configFile: false, logLevel: 'warn', publicDir: false, build: { outDir: out, emptyOutDir: false, target: 'es2022', minify: false, ssr, rollupOptions: { external, output: { entryFileNames: 'index.js', format: 'es' } } }, ssr: { noExternal: true, external } })
  const code = readFileSync(`${out}/index.js`, 'utf8')
  const missing = [...code.matchAll(/^import .* from ["']([^"']+)["']/gm)].map(m => m[1]).filter(x => !external.includes(x))
  if (missing.length) throw new Error(`Not pinned in ${out}/deno.json: ${missing.join(', ')}`)
  if (/service_role|sb_secret_/.test(code)) throw new Error('A secret-looking value is in the bundle.')
  console.log(`${name}: ${Math.round(statSync(`${out}/index.js`).size / 1024)} kB, imports ${external.join(', ')}`)
}
