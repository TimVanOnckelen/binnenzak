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
 * Dezelfde lijst als NETWERK_NAMEN in scripts/privacy-guard.mjs (reviewbevinding #172): twee
 * vangnetten met verschillende lijsten geven een vals gevoel van dubbele dekking. Waarom elk:
 * elk van deze API's stuurt een verzoek naar een vrij te kiezen URL (Worker en importScripts laden
 * code die zelf weer verzoeken kan doen; RTCPeerConnection lekt via STUN/TURN).
 */
const NETWERK_NAMEN = [
  'fetch',
  'fetchLater',
  'XMLHttpRequest',
  'WebSocket',
  'WebTransport',
  'EventSource',
  'RTCPeerConnection',
  'webkitRTCPeerConnection',
  'Worker',
  'SharedWorker',
  'importScripts',
]
const NAMEN_REGEX = `/^(?:${[...NETWERK_NAMEN, 'sendBeacon', 'serviceWorker'].join('|')})$/`
function geenNetwerkcode(wie) {
  const message = `Geen netwerkcode in ${wie}.`
  return {
    'no-restricted-globals': ['error', ...NETWERK_NAMEN.map((name) => ({ name, message }))],
    'no-restricted-properties': [
      'error',
      // Ook `window['fetch']`: deze regel leest een vaste string als index als eigenschap.
      ...['window', 'globalThis', 'self'].flatMap((object) => [...NETWERK_NAMEN, 'open', 'Image'].map((property) => ({ object, property, message }))),
    ],
    'no-restricted-syntax': [
      'error',
      { selector: "MemberExpression[property.name='sendBeacon']", message: `Geen sendBeacon in ${wie}.` },
      // navigator.serviceWorker.register en co.: elke toegang, want registreren is het enige doel.
      { selector: "MemberExpression[property.name='serviceWorker']", message: `Geen service worker in ${wie}.` },
      // new Image() laadt een URL, met de inhoud in de query. Alleen als constructor: een type of
      // variabele met de naam Image is geen verzoek.
      { selector: "NewExpression[callee.name='Image']", message: `Geen new Image() in ${wie}.` },
      // Een netwerknaam als vaste index op een willekeurig object (`x['fetch']`), of als vaste
      // string in een aanroep op Reflect of Object (`Reflect.get(globalThis, 'fetch')`). Waarom
      // alleen die twee hier: de tests van de shell vallen onder deze regel en doen bewust
      // `vi.stubGlobal('fetch', spy)` om te bewijzen dat er geen verzoek is. De packages krijgen
      // hieronder de strengere variant (elke aanroep), zoals de privacy-guard.
      { selector: `MemberExpression[computed=true] > Literal.property[value=${NAMEN_REGEX}]`, message },
      { selector: `CallExpression[callee.object.name=/^(?:Reflect|Object)$/] > Literal.arguments[value=${NAMEN_REGEX}]`, message },
      {
        selector: `CallExpression[callee.object.name=/^(?:Reflect|Object)$/] > TemplateLiteral.arguments[expressions.length=0] > TemplateElement[value.cooked=${NAMEN_REGEX}]`,
        message,
      },
      {
        selector: 'ImportExpression > Literal[value=/^(?:[a-z][a-z0-9+.-]*:|\\/\\/)/i]',
        message: `Geen import() van een URL in ${wie}.`,
      },
      { selector: 'ImportExpression > :not(Literal)', message: `Alleen import() met een vaste, relatieve module in ${wie}.` },
    ],
  }
}

/*
 * In de packages ook geen dynamische URL in JSX van een HTML-element (src, href, action...):
 * <img src={x}> lekt net zo goed als fetch(x). Niet in de shell: die linkt bewust naar de paden van
 * de apps (Tiles, RecentList), en die komen uit de vaste registry. Zelfde regel als de
 * privacy-guard. Een vaste tekst mag; een eigen component (hoofdletter) telt niet.
 */
const JSX_URL_SELECTOR =
  'JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name=/^(?:src|srcSet|href|xlinkHref|action|formAction|poster)$/] > JSXExpressionContainer > :not(Literal, TemplateLiteral[expressions.length=0])'

/**
 * De strenge variant voor de packages en Signaleringsplan: ook geen dynamische URL in JSX en geen
 * netwerknaam als vaste string in eender welke aanroep, zoals de privacy-guard.
 */
function strengGeenNetwerkcode(wie) {
  const regels = geenNetwerkcode(wie)
  const [niveau, ...selectors] = regels['no-restricted-syntax']
  const message = `Geen netwerkcode in ${wie}.`
  return {
    ...regels,
    'no-restricted-syntax': [
      niveau,
      ...selectors,
      { selector: JSX_URL_SELECTOR, message: `Geen dynamische URL in JSX in ${wie}.` },
      { selector: `CallExpression > Literal.arguments[value=${NAMEN_REGEX}]`, message },
      { selector: `CallExpression > TemplateLiteral.arguments[expressions.length=0] > TemplateElement[value.cooked=${NAMEN_REGEX}]`, message },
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
    files: ['packages/{core,connectors,ui,export,richtext}/src/**/*.{ts,tsx}'],
    // Dezelfde twee exacte paden als NETWERK_UITZONDERINGEN in scripts/privacy-guard.mjs, met
    // dezelfde reden: testcode die ESLint hierboven uit productiecode weert.
    ignores: ['**/*.test.{ts,tsx}', 'packages/core/src/testkit.ts', 'packages/connectors/src/contract.ts'],
    rules: strengGeenNetwerkcode('de gedeelde packages (#172, ADR-0001)'),
  },
  {
    // Signaleringsplan (#177) heeft geen eigen netwerkcode, zoals NETWERK_PAKKETTEN in de
    // privacy-guard: de app stelt haar opslag samen uit core en connectors (ADR-0002) en doet zelf
    // geen verzoek. Het enige verzoek van de app is het token-verzoek naar de licentie-API, en dat
    // zit in @binnenzak/license (fetchLicenseToken, via @binnenzak/ui; ADR-0005, #187), niet in de
    // app. De connectors naar Microsoft (#22, #23) komen in packages/connectors, niet in de app.
    // Tests vallen erbuiten, zoals bij de packages.
    files: ['apps/signaleringsplan/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: strengGeenNetwerkcode('Signaleringsplan (#177, ADR-0001)'),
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
