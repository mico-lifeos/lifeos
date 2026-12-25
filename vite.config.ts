/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
const BUILD_ID = `${pkg.version}-${Date.now().toString(36)}`

// Stamps the service worker with this build's id so each deploy gets a fresh shell cache.
function stampServiceWorker(): Plugin {
  let out = 'dist'
  return {
    name: 'lifeos-sw-stamp',
    apply: 'build',
    configResolved(c) { out = c.build.outDir },
    closeBundle() {
      const f = resolve(out, 'sw.js')
      writeFileSync(f, readFileSync(f, 'utf8').replace('__BUILD_ID__', BUILD_ID))
      // A real page at the address Supabase's OAuth server sends the browser to (GitHub Pages has no rewrites).
      mkdirSync(resolve(out, 'oauth/consent'), { recursive: true })
      copyFileSync(resolve(out, 'index.html'), resolve(out, 'oauth/consent/index.html'))
    },
  }
}

// Content-Security-Policy for the production build only (GitHub Pages cannot send headers, so it is a meta tag).
function csp(supabaseUrl: string): Plugin {
  return {
    name: 'lifeos-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const origin = supabaseUrl ? new URL(supabaseUrl).origin : ''
      const ws = origin.replace(/^https:/, 'wss:')
      const policy = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data:",
        "font-src 'self'",
        `connect-src 'self' ${origin} ${ws}`.trim(),
        "manifest-src 'self'",
        "worker-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')
      return html.replace('<!-- CSP -->', `<meta http-equiv="Content-Security-Policy" content="${policy}">`)
    },
  }
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  if (command === 'build' && mode === 'production' && (env.VITE_DATA_BACKEND ?? process.env.VITE_DATA_BACKEND) === 'memory') {
    throw new Error('Refusing to build production with the in-memory demo backend.')
  }
  // `--mode artifact` builds the same app for a private Claude artifact: relative paths, its own entry page, no service worker or CSP tag (Claude sets both).
  const artifact = mode === 'artifact'
  return {
    base: artifact ? './' : '/lifeos/',
    publicDir: artifact ? false as const : 'public',
    plugins: artifact ? [react()] : [react(), csp(env.VITE_SUPABASE_URL ?? ''), stampServiceWorker()],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    build: {
    ...(artifact && { outDir: 'dist-artifact' }),
    // The PDF reader's worker is a .mjs file. As .js every server gives it the type that browsers ask of a module.
    rollupOptions: { ...(artifact && { input: 'artifact.html' }), output: { assetFileNames: a => (a.names[0]?.endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]') } },
    // Shell = React + supabase-js (~570 kB raw); every page except Today/Tasks is lazy-loaded.
    chunkSizeWarningLimit: 650, target: 'es2022', sourcemap: false },
    test: {
      include: ['src/**/*.test.ts', 'tests/db/**/*.test.ts', 'tests/contract/**/*.test.ts', 'tests/connector/**/*.test.ts', 'tests/server/**/*.test.ts', 'tests/live/**/*.test.ts'],
      environment: 'node',
      testTimeout: 20_000,
    },
  }
})
