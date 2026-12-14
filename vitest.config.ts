import { defineConfig } from 'vitest/config'

// Eén `npm test` voor alle workspaces. Elke workspace met een eigen vite.config.ts (of een
// vitest-config) brengt zijn eigen testinstellingen mee; de rest krijgt de standaard.
export default defineConfig({
  test: {
    projects: [
      'apps/*',
      'packages/*',
      'services/*',
      { test: { name: 'scripts', include: ['scripts/**/*.test.mjs'], environment: 'node' } },
    ],
  },
})
