import { defineConfig } from 'vitest/config'

// Eén ESM-bundel voor het Edge Script (spec licentie-API §8.2), zonder nieuwe dependency.
// noExternal: alles (ook @binnenzak/license en jwks.json) zit in het ene bestand; het Edge
// Script kan geen node_modules laden, en we laden nooit iets van een CDN (ADR-0001).
export default defineConfig({
  build: {
    ssr: 'src/index.ts',
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    minify: false,
    sourcemap: false,
    rollupOptions: { output: { format: 'es', entryFileNames: 'license-api.mjs' } },
  },
  ssr: { noExternal: true, target: 'webworker' },
  test: {
    name: 'license-api',
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
})
