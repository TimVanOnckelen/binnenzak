/*
 * ALLEEN VOOR TESTS. Laadt de fixtures en compileert de JSON Schema's met Ajv.
 *
 * Waarom apart en nooit vanuit app-code: Ajv compileert met `new Function`, en de CSP van de
 * app laat geen `unsafe-eval` toe (spec §8.2). ESLint verbiedt `ajv` en dit bestand buiten
 * tests (eslint.config.js), en `npm run guard:dist` plus de e2e-test van de CSP vangen het op
 * als het toch in de bundle zou belanden.
 */
import Ajv2020 from 'ajv/dist/2020'
import { IDBFactory } from 'fake-indexeddb'
import { expect, vi } from 'vitest'

const rawFixtures = import.meta.glob('../fixtures/**/*', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>
const rawSchemas = import.meta.glob('../schema/**/*.schema.json', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

export interface Fixture {
  /** Pad vanaf fixtures/, bv. `geldig/plan-v2.binnenzak` of `signaleringsplan/geldig/volledig.binnenzak`. */
  name: string
  /**
   * De eerste map. De fixtures van Gezinsplan staan rechtstreeks in de groepen; die van
   * Signaleringsplan (#175) samen onder `signaleringsplan/`, zodat de lussen van Gezinsplan over
   * `fixturesIn('geldig')` ze niet oppikken. Zie signaleringsplanFixturesIn.
   */
  group: 'geldig' | 'oud' | 'import' | 'toekomst' | 'ongeldig' | 'signaleringsplan'
  text: string
}

export const fixtures: Fixture[] = Object.entries(rawFixtures)
  .map(([path, text]) => {
    const name = path.replace(/^\.\.\/fixtures\//, '')
    return { name, group: name.split('/')[0] as Fixture['group'], text }
  })
  .sort((a, b) => a.name.localeCompare(b.name))

export const fixturesIn = (group: Fixture['group']) => fixtures.filter((f) => f.group === group)
/** Groepen van Signaleringsplan (spec signaleringsplan.md §11.1). */
export type SignaleringsplanGroup = 'geldig' | 'ongeldig' | 'toekomst' | 'andere-app'

/** Fixtures in `signaleringsplan/<sub>/`, alleen `.binnenzak` (geen vastgelegde verwachtingen). */
export const signaleringsplanFixturesIn = (sub: SignaleringsplanGroup) =>
  fixtures.filter((f) => f.name.startsWith(`signaleringsplan/${sub}/`) && f.name.endsWith('.binnenzak'))

export const fixture = (name: string): Fixture => {
  const f = fixtures.find((x) => x.name === name)
  if (!f) throw new Error(`fixture ontbreekt: ${name}`)
  return f
}

const schema = (file: string): Record<string, unknown> => {
  const raw = rawSchemas[`../schema/${file}`]
  if (!raw) throw new Error(`schema ontbreekt: ${file}`)
  return JSON.parse(raw)
}

export const schemas = {
  envelope: schema('envelope.v1.schema.json'),
  gezinsplanV1: schema('gezinsplan/payload.v1.schema.json'),
  gezinsplanV2: schema('gezinsplan/payload.v2.schema.json'),
  gezinsplanV3: schema('gezinsplan/payload.v3.schema.json'),
  gezinsplanV4: schema('gezinsplan/payload.v4.schema.json'),
  signaleringsplanV1: schema('signaleringsplan/payload.v1.schema.json'),
}

// strict: een tikfout in een schema (onbekend sleutelwoord) moet de test laten falen.
// allowUnionTypes: het schema gebruikt bewust ["string", "null"] (spec §2.1).
const ajv = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: true })
export const ajvValidate = {
  envelope: ajv.compile(schemas.envelope),
  gezinsplanV1: ajv.compile(schemas.gezinsplanV1),
  gezinsplanV2: ajv.compile(schemas.gezinsplanV2),
  gezinsplanV3: ajv.compile(schemas.gezinsplanV3),
  gezinsplanV4: ajv.compile(schemas.gezinsplanV4),
  signaleringsplanV1: ajv.compile(schemas.signaleringsplanV1),
}

/** Ajv-oordeel over de payload van een envelop, of null als er geen schema voor is. */
export function ajvPayloadValid(env: unknown): boolean | null {
  if (typeof env !== 'object' || env === null) return null
  const e = env as Record<string, unknown>
  if (e.encryption) return null
  if (e.app === 'signaleringsplan') return e.schemaVersion === 1 ? ajvValidate.signaleringsplanV1(e.payload) : null
  if (e.app !== 'gezinsplan') return null
  if (e.schemaVersion === 1) return ajvValidate.gezinsplanV1(e.payload)
  if (e.schemaVersion === 2) return ajvValidate.gezinsplanV2(e.payload)
  if (e.schemaVersion === 3) return ajvValidate.gezinsplanV3(e.payload)
  if (e.schemaVersion === 4) return ajvValidate.gezinsplanV4(e.payload)
  return null
}

/*
 * "De modus `shared` bewaart niets" (#172, ADR-0007), voor de tests van elke verhuisde module.
 * Een nep-IndexedDB als `globalThis.indexedDB` die elke `open` noteert: niet alleen of er na
 * afloop een database staat, maar ook of de code er ooit een probeerde te openen.
 */
export interface WatchedIndexedDb {
  factory: IDBFactory
  /** Namen van elke `indexedDB.open`, in volgorde. */
  opened: string[]
}

export function watchIndexedDb(): WatchedIndexedDb {
  const factory = new IDBFactory()
  const opened: string[] = []
  const open = factory.open.bind(factory)
  factory.open = ((name: string, version?: number) => {
    opened.push(name)
    return open(name, version)
  }) as IDBFactory['open']
  vi.stubGlobal('indexedDB', factory)
  return { factory, opened }
}

/** Geen `indexedDB.open`, geen database, en de gegeven Web Storage (standaard localStorage) leeg. */
export async function expectNothingStored(
  watched: WatchedIndexedDb,
  storages: Pick<Storage, 'length'>[] = [globalThis.localStorage],
): Promise<void> {
  expect(watched.opened).toEqual([])
  expect(await watched.factory.databases()).toEqual([])
  for (const s of storages) expect(s.length).toBe(0)
}
