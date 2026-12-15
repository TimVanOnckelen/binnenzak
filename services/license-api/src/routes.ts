/*
 * De routetabel (#18, spec licentie-API §4). Eén bron voor de router, de logging (routesjabloon)
 * en de conformiteitstest met openapi.yaml (S12): een route die niet in de OpenAPI staat, of
 * omgekeerd, geeft een rode test.
 */

export type RouteId = 'token' | 'jwks' | 'openapi' | 'tenant' | 'seats' | 'release' | 'audit' | 'intern-staffels'
export type Role = 'Binnenzak.User' | 'Binnenzak.Admin'
/**
 * `dienst`: geen Entra-token, maar de dienstsleutel van de meldingsdienst (#20, ADR-0013). Een
 * aparte soort en geen derde app-rol: de meldingsdienst is geen gebruiker in de Entra van een
 * klant, en een Entra-token mag dit endpoint nooit openen.
 */
export type Auth = Role | 'dienst'

export interface QueryParam {
  name: string
  min: number
  max: number
  kind: 'integer' | 'cursor'
}

export interface Route {
  id: RouteId
  method: 'GET' | 'POST'
  /** Het sjabloon zoals in openapi.yaml en in de logregel. */
  template: string
  query: readonly QueryParam[]
  /** null = geen authenticatie (alleen de JWKS). */
  role: Auth | null
}

const CURSOR: QueryParam = { name: 'cursor', min: 1, max: 64, kind: 'cursor' }

export const ROUTES: readonly Route[] = [
  { id: 'token', method: 'POST', template: '/v1/token', query: [], role: 'Binnenzak.User' },
  { id: 'jwks', method: 'GET', template: '/.well-known/jwks.json', query: [], role: null },
  { id: 'openapi', method: 'GET', template: '/openapi.yaml', query: [], role: null },
  { id: 'tenant', method: 'GET', template: '/v1/tenant', query: [], role: 'Binnenzak.Admin' },
  {
    id: 'seats',
    method: 'GET',
    template: '/v1/seats',
    query: [{ name: 'limit', min: 1, max: 500, kind: 'integer' }, CURSOR],
    role: 'Binnenzak.Admin',
  },
  { id: 'release', method: 'POST', template: '/v1/seats/{id}/release', query: [], role: 'Binnenzak.Admin' },
  {
    id: 'audit',
    method: 'GET',
    template: '/v1/audit',
    query: [{ name: 'limit', min: 1, max: 200, kind: 'integer' }, CURSOR],
    role: 'Binnenzak.Admin',
  },
  {
    id: 'intern-staffels',
    method: 'GET',
    template: '/v1/intern/staffels',
    query: [{ name: 'limit', min: 1, max: 500, kind: 'integer' }, CURSOR],
    role: 'dienst',
  },
]

export const DEFAULT_LIMIT: Partial<Record<RouteId, number>> = { seats: 100, audit: 50, 'intern-staffels': 100 }

export interface Match {
  route: Route
  /** Alleen voor `release`: het ruwe pad-segment, nog niet gevalideerd. */
  pathId?: string
}

const RELEASE = /^\/v1\/seats\/([^/]*)\/release$/

/**
 * Zoekt de routes voor een pad. Exacte vergelijking, geen normalisatie: `/v1/token/` of
 * `/V1/token` is een onbekend pad (404). Zo kan er geen tweede schrijfwijze bestaan die een
 * controle omzeilt.
 */
export function matchPath(pathname: string): { routes: Route[]; pathId?: string } {
  const exact = ROUTES.filter((r) => r.id !== 'release' && r.template === pathname)
  if (exact.length > 0) return { routes: exact }
  const m = RELEASE.exec(pathname)
  if (m) return { routes: ROUTES.filter((r) => r.id === 'release'), pathId: m[1] }
  return { routes: [] }
}
