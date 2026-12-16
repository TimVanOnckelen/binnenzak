import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import geenHardeTeksten from './eslint-rules/geen-harde-teksten.js'
import { defineConfig, globalIgnores } from 'eslint/config'

/*
 * Geen netwerkcode: dezelfde regels voor de shell (#106) en voor de gedeelde packages (#172).
 * `wie` staat in de melding, zodat duidelijk is welke beslissing een overtreding raakt.
 */
const NETWERK_NAMEN = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource']
function geenNetwerkcode(wie) {
  const message = `Geen netwerkcode in ${wie}.`
  return {
    'no-restricted-globals': ['error', ...NETWERK_NAMEN.map((name) => ({ name, message }))],
    'no-restricted-properties': [
      'error',
      ...['window', 'globalThis', 'self'].flatMap((object) => NETWERK_NAMEN.map((property) => ({ object, property, message }))),
    ],
    'no-restricted-syntax': [
      'error',
      { selector: "MemberExpression[property.name='sendBeacon']", message: `Geen sendBeacon in ${wie}.` },
      {
        selector: 'ImportExpression > Literal[value=/^(?:[a-z][a-z0-9+.-]*:|\\/\\/)/i]',
        message: `Geen import() van een URL in ${wie}.`,
      },
      { selector: 'ImportExpression > :not(Literal)', message: `Alleen import() met een vaste, relatieve module in ${wie}.` },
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
    rules: geenNetwerkcode('de shell (#106, ADR-0001)'),
  },
  {
    // De gedeelde packages hebben geen netwerkcode (#172, ADR-0001). Sinds #172 staan opslag,
    // versleuteling en ontgrendelen hier: een verzoek vanuit deze code kan inhoud of sleutels
    // lekken, en dat zie je niet in de review van een app. Vangnet bij het schrijven, naast de
    // controle `netwerkcode` van de privacy-guard; de CSP blijft de echte grens. @binnenzak/license
    // valt er bewust buiten (die haalt een token op, ADR-0005). Krijgt connectors echte
    // netwerkcode (M365, #21), dan krijgt dat ene bestand hier een uitzondering, met een eigen review.
    files: ['packages/{core,connectors,ui,export}/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'packages/core/src/testkit.ts', 'packages/connectors/src/contract.ts'],
    rules: geenNetwerkcode('de gedeelde packages (#172, ADR-0001)'),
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
