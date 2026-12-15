import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import geenHardeTeksten from './eslint-rules/geen-harde-teksten.js'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', '.claude']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  {
    // Ajv compileert schema's met `new Function`; de CSP laat geen unsafe-eval toe. Ajv en de
    // testkit (die Ajv laadt) mogen dus alleen in tests (#10, spec bestandsformaat §8.2).
    // De contractsuite van de connectors en fake-indexeddb zijn testcode (#11): in de bundle
    // zou een nep-IndexedDB de echte vervangen en zou vitest mee geladen worden.
    files: ['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.ts', 'services/*/src/**/*.ts'],
    ignores: ['**/*.test.{ts,tsx}', 'packages/core/src/testkit.ts', 'packages/connectors/src/contract.ts', 'services/license-api/src/testkit.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['ajv', 'ajv/*'], message: 'Ajv alleen in tests: de CSP laat geen eval toe (spec bestandsformaat §8.2).' },
            { group: ['**/testkit'], message: 'De testkit laadt Ajv en is alleen voor tests.' },
            { group: ['**/contract'], message: 'De contractsuite van de connectors is alleen voor tests.' },
            { group: ['fake-indexeddb', 'fake-indexeddb/*'], message: 'fake-indexeddb alleen in tests.' },
          ],
        },
      ],
    },
  },
  {
    // Alle UI-teksten komen uit nl-BE.json (B-07, #15).
    files: ['apps/*/src/**/*.{ts,tsx}', 'packages/ui/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'apps/gezinsplan/src/i18n/**', 'apps/gezinsplan/src/types/planDSL.ts'],
    plugins: { binnenzak: { rules: { 'geen-harde-teksten': geenHardeTeksten } } },
    rules: { 'binnenzak/geen-harde-teksten': 'error' },
  },
  {
    // CI-scripts (privacy-guard) draaien in Node, niet in de browser.
    files: ['scripts/**/*.mjs'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: globals.node,
    },
  },
])
