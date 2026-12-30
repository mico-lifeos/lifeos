import { defineConfig } from 'vite'
export default defineConfig({ root: 'tests/contract', base: './', publicDir: false, build: { outDir: '../../dist-selftest', emptyOutDir: true, target: 'es2022', rollupOptions: { output: { entryFileNames: 'assets/selftest.js', chunkFileNames: 'assets/[name].js' } } } })
