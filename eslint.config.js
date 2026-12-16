import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import geenHardeTeksten from './eslint-rules/geen-harde-teksten.js'
import { defineConfig, globalIgnores } from 'eslint/config'

// Netwerkverbod (#106, #173, ADR-0001), gedeeld zodat shell en export niet uit elkaar groeien.
const NETWERK_GLOBALS = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource']
function geenNetwerkRegels(waar, issue) {
  return {
    'no-restricted-globals': [
      'error',
      ...NETWERK_GLOBALS.map((name) => ({ name, message: `Geen netwerkcode ${waar} (${issue}, ADR-0001).` })),
    ],
    'no-restricted-properties': [
      'error',
      ...['window', 'globalThis', 'self'].flatMap((object) =>
        NETWERK_GLOBALS.map((property) => ({
          object,
          property,
          message: `Geen netwerkcode ${waar} (${issue}, ADR-0001).`,
        })),
      ),
    ],
    'no-restricted-syntax': [
      'error',
      { selector: "MemberExpression[property.name='sendBeacon']", message: `Geen sendBeacon ${waar} (${issue}, ADR-0001).` },
      {
        selector: 'ImportExpression > Literal[value=/^(?:[a-z][a-z0-9+.-]*:|\\/\\/)/i]',
        message: `Geen import() van een URL ${waar} (${issue}, ADR-0001).`,
      },
      { selector: 'ImportExpression > :not(Literal)', message: `Alleen import() met een vaste, relatieve module ${waar} (${issue}).` },
    ],
  }
}

export default defineConfig([
  globalIgnores(['dist', 'apps/*/dist', '.claude']),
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
    ignores: ['**/*.test.{ts,tsx}', 'apps/gezinsplan/src/i18n/**', 'apps/shell/src/i18n/**', 'apps/gezinsplan/src/types/planDSL.ts'],
    plugins: { binnenzak: { rules: { 'geen-harde-teksten': geenHardeTeksten } } },
    rules: { 'binnenzak/geen-harde-teksten': 'error' },
  },
  {
    // De shell heeft geen netwerkcode (#106, ADR-0001, shell.md §10.2). Shell en apps delen één
    // origin en dus één opslag: een verzoek vanuit de shell kan de opslag van elke app lekken. De
    // CSP blijft de echte grens; dit is een vangnet bij het schrijven, naast de privacy-guard en
    // apps/shell/src/geenNetwerk.test.ts. Ook src/session/ valt eronder zolang aanmelden er niet is
    // (#107 deel 3 leest alleen de gecachete token). Deel 2 (na #21) geeft één bestand in
    // src/session/ een uitzondering, met een eigen review.
    files: ['apps/shell/src/**/*.{ts,tsx}'],
    rules: geenNetwerkRegels('in de shell', '#106'),
  },
  {
    // @binnenzak/export krijgt de volledige plan-inhoud (sheetOps, buildDossierPdf) en mag die
    // nergens heen sturen (#173, ADR-0001). De privacy-guard ziet alleen externe hostnamen, geen
    // fetch naar dezelfde origin of naar een dynamische URL; daarom hetzelfde verbod als de shell,
    // naast packages/export/src/geenNetwerk.test.ts. De CSP blijft de echte grens.
    files: ['packages/export/src/**/*.{ts,tsx}'],
    rules: geenNetwerkRegels('in @binnenzak/export', '#173'),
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
