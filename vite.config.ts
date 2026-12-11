/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
const BUILD_ID = `${pkg.version}-${Date.now().toString(36)}`

// Stamps the service worker with this build's id so each deploy gets a fresh shell cache.
function stampServiceWorker(): Plugin {
  return {
    name: 'lifeos-sw-stamp',
    apply: 'build',
    closeBundle() {
      const f = resolve('dist/sw.js')
      writeFileSync(f, readFileSync(f, 'utf8').replace('__BUILD_ID__', BUILD_ID))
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
  return {
    base: '/lifeos/',
    plugins: [react(), csp(env.VITE_SUPABASE_URL ?? ''), stampServiceWorker()],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    build: {
    // Shell = React + supabase-js (~570 kB raw); every page except Today/Tasks is lazy-loaded.
    chunkSizeWarningLimit: 650, target: 'es2022', sourcemap: false },
    test: {
      include: ['src/**/*.test.ts', 'tests/db/**/*.test.ts', 'tests/live/**/*.test.ts'],
      environment: 'node',
      testTimeout: 20_000,
    },
  }
})
