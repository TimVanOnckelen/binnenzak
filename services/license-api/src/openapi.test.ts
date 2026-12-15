import { describe, expect, it } from 'vitest'
import { ROUTES } from './routes'
import { loadOpenApi, responseValidator } from './testkit'

// S11, S12 (spec licentie-API §10.1): openapi.yaml is de bron van de waarheid voor het contract.
// Deze tests houden de routetabel van de code en de strikte request-schema's gelijk met het bestand.

const doc = loadOpenApi()
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolve(node: any): any {
  if (node && typeof node.$ref === 'string') {
    const parts = node.$ref.replace(/^#\//, '').split('/')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return resolve(parts.reduce((acc: any, p: string) => acc[p], doc))
  }
  return node
}

function operations() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result: { path: string; method: string; op: any }[] = []
  for (const [path, item] of Object.entries(doc.paths)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [method, op] of Object.entries(item as any)) {
      if (METHODS.includes(method)) result.push({ path, method: method.toUpperCase(), op })
    }
  }
  return result
}

describe('openapi.yaml', () => {
  it('is OpenAPI 3.1', () => {
    expect(doc.openapi).toMatch(/^3\.1\./)
  })

  it('S11: elk request-schema heeft additionalProperties: false', () => {
    let bodies = 0
    for (const { op } of operations()) {
      if (!op.requestBody) continue
      const content = resolve(op.requestBody).content
      expect(Object.keys(content)).toEqual(['application/json'])
      const schema = resolve(content['application/json'].schema)
      expect(schema.type).toBe('object')
      expect(schema.additionalProperties).toBe(false)
      expect(schema.maxProperties).toBe(0)
      bodies++
    }
    expect(bodies).toBe(2)
  })

  it('S11: alleen POST-operaties hebben een requestBody', () => {
    for (const { method, op } of operations()) expect(Boolean(op.requestBody)).toBe(method === 'POST')
  })

  it('S11: elk antwoordschema met properties is strikt (additionalProperties: false)', () => {
    for (const [name, schema] of Object.entries(doc.components.schemas)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const s = schema as any
      if (s.properties) expect(s.additionalProperties, name).toBe(false)
    }
  })

  it('S11 en S12: de parameterlijst van elke operatie is volledig en gelijk aan de code', () => {
    for (const route of ROUTES) {
      const op = doc.paths[route.template]?.[route.method.toLowerCase()]
      expect(op, `${route.method} ${route.template}`).toBeDefined()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const params = (op.parameters ?? []).map(resolve) as any[]
      const query = params.filter((p) => p.in === 'query')
      expect(query.map((p) => p.name).sort()).toEqual(route.query.map((q) => q.name).sort())
      for (const q of route.query) {
        const p = query.find((x) => x.name === q.name)
        const schema = resolve(p.schema)
        if (q.kind === 'integer') {
          expect(schema.type).toBe('integer')
          expect([schema.minimum, schema.maximum]).toEqual([q.min, q.max])
        } else {
          expect(schema.pattern).toBe('^[A-Za-z0-9_-]{1,64}$')
        }
      }
      const pathParams = params.filter((p) => p.in === 'path').map((p) => p.name)
      expect(pathParams).toEqual([...route.template.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]))
      // Geen header- of cookieparameters: de enige header is Authorization (securityScheme).
      expect(params.filter((p) => p.in === 'header' || p.in === 'cookie')).toEqual([])
    }
  })

  it('S12: elke route van de code staat in openapi.yaml en omgekeerd, met dezelfde methodes', () => {
    const fromDoc = operations()
      .map(({ path, method }) => `${method} ${path}`)
      .sort()
    const fromCode = ROUTES.map((r) => `${r.method} ${r.template}`).sort()
    expect(fromDoc).toEqual(fromCode)
  })

  it('elke operatie met authenticatie documenteert 401 en 403, en elke operatie 400', () => {
    for (const { path, op } of operations()) {
      expect(op.responses['400'], path).toBeDefined()
      const open = Array.isArray(op.security) && op.security.length === 0
      expect(Boolean(op.responses['401']), path).toBe(!open)
      expect(Boolean(op.responses['403']), path).toBe(!open)
    }
  })

  it('de foutcodes in openapi.yaml zijn die van de spec (§6)', () => {
    expect(doc.components.schemas.Error.properties.code.enum.sort()).toEqual(
      [
        'ongeldig-verzoek',
        'ongeldig-sso-token',
        'geen-app-rol',
        'tenant-onbekend',
        'geen-abonnement',
        'licentie-verlopen',
        'origin-niet-toegelaten',
        'niet-gevonden',
        'methode-niet-toegelaten',
        'te-groot',
        'verkeerd-type',
        'te-veel-verzoeken',
        'interne-fout',
        'tijdelijk-niet-beschikbaar',
      ].sort(),
    )
  })

  it('S13-hulp: de validator weigert een extra veld in een antwoord', () => {
    const validate = responseValidator()
    expect(validate('/v1/token', 'POST', 200, { token: 'a.b.c' }).ok).toBe(true)
    expect(validate('/v1/token', 'POST', 200, { token: 'a.b.c', naam: 'x' }).ok).toBe(false)
    expect(validate('/v1/token', 'POST', 400, { code: 'ongeldig-verzoek' }).ok).toBe(true)
    expect(validate('/v1/token', 'POST', 400, { code: 'ongeldig-verzoek', detail: 'x' }).ok).toBe(false)
  })
})
