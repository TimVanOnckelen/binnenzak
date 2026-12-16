/*
 * ALLEEN VOOR TESTS. Laadt de fixtures en compileert de JSON Schema's met Ajv.
 *
 * Waarom apart en nooit vanuit app-code: Ajv compileert met `new Function`, en de CSP van de
 * app laat geen `unsafe-eval` toe (spec §8.2). ESLint verbiedt `ajv` en dit bestand buiten
 * tests (eslint.config.js), en `npm run guard:dist` plus de e2e-test van de CSP vangen het op
 * als het toch in de bundle zou belanden.
 */
import Ajv2020 from 'ajv/dist/2020'

const rawFixtures = import.meta.glob('../fixtures/**/*', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>
const rawSchemas = import.meta.glob('../schema/**/*.schema.json', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

export interface Fixture {
  /** Pad vanaf fixtures/, bv. `geldig/plan-v2.binnenzak`. */
  name: string
  group: 'geldig' | 'oud' | 'import' | 'toekomst' | 'ongeldig'
  text: string
}

export const fixtures: Fixture[] = Object.entries(rawFixtures)
  .map(([path, text]) => {
    const name = path.replace(/^\.\.\/fixtures\//, '')
    return { name, group: name.split('/')[0] as Fixture['group'], text }
  })
  .sort((a, b) => a.name.localeCompare(b.name))

export const fixturesIn = (group: Fixture['group']) => fixtures.filter((f) => f.group === group)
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
}

/** Ajv-oordeel over de payload van een envelop, of null als er geen schema voor is. */
export function ajvPayloadValid(env: unknown): boolean | null {
  if (typeof env !== 'object' || env === null) return null
  const e = env as Record<string, unknown>
  if (e.app !== 'gezinsplan' || e.encryption) return null
  if (e.schemaVersion === 1) return ajvValidate.gezinsplanV1(e.payload)
  if (e.schemaVersion === 2) return ajvValidate.gezinsplanV2(e.payload)
  if (e.schemaVersion === 3) return ajvValidate.gezinsplanV3(e.payload)
  if (e.schemaVersion === 4) return ajvValidate.gezinsplanV4(e.payload)
  return null
}
