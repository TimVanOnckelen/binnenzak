/*
 * Antwoorden, foutcodes en CORS van de licentie-API (#18, spec licentie-API §2 en §6).
 *
 * Waarom vaste foutcodes zonder tekst: een foutmelding die invoer citeert (een token, een
 * veldnaam, een stuk body) kan inhoud of persoonsgegevens terug laten lopen naar een log of een
 * diagnoserapport (ADR-0001, B-16). Een fout is dus altijd exact `{ "code": "<foutcode>" }`.
 */

export type ErrorCode =
  | 'ongeldig-verzoek'
  | 'ongeldig-sso-token'
  | 'geen-app-rol'
  | 'tenant-onbekend'
  | 'geen-abonnement'
  | 'licentie-verlopen'
  | 'origin-niet-toegelaten'
  | 'niet-gevonden'
  | 'methode-niet-toegelaten'
  | 'te-groot'
  | 'verkeerd-type'
  | 'te-veel-verzoeken'
  | 'interne-fout'
  | 'tijdelijk-niet-beschikbaar'

/** Een fout die de router als `{ code }` met deze status teruggeeft. Draagt nooit invoer mee. */
export class ApiError extends Error {
  readonly status: number
  readonly code: ErrorCode
  readonly headers: Record<string, string>
  constructor(status: number, code: ErrorCode, headers: Record<string, string> = {}) {
    super(code)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.headers = headers
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError

/** Headers op elk antwoord (spec §2). */
const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000',
}

export const JSON_TYPE = 'application/json; charset=utf-8'

export function jsonResponse(status: number, body: string, extra: Record<string, string> = {}): Response {
  const headers = new Headers({ ...SECURITY_HEADERS, 'Content-Type': JSON_TYPE, 'Cache-Control': 'no-store' })
  for (const [k, v] of Object.entries(extra)) headers.set(k, v)
  return new Response(body, { status, headers })
}

/** Een statisch antwoord van de API, zoals het OpenAPI-bestand (#118): dezelfde security headers, geen JSON. */
export function yamlResponse(body: string, extra: Record<string, string> = {}): Response {
  const headers = new Headers({ ...SECURITY_HEADERS, 'Content-Type': 'application/yaml' })
  for (const [k, v] of Object.entries(extra)) headers.set(k, v)
  return new Response(body, { status: 200, headers })
}

export function errorResponse(error: ApiError): Response {
  const extra: Record<string, string> = { ...error.headers }
  // RFC 6750: een 401 op een bearer-API zegt welk schema verwacht wordt, zonder details.
  if (error.status === 401) extra['WWW-Authenticate'] = 'Bearer'
  return jsonResponse(error.status, JSON.stringify({ code: error.code }), extra)
}

export function emptyResponse(status: number, extra: Record<string, string> = {}): Response {
  const headers = new Headers({ ...SECURITY_HEADERS, 'Cache-Control': 'no-store' })
  for (const [k, v] of Object.entries(extra)) headers.set(k, v)
  return new Response(null, { status, headers })
}

// ---------------------------------------------------------------------------------------------
// CORS (spec §2)

export const CORS_METHODS = 'GET, POST'
export const CORS_HEADERS = 'Authorization, Content-Type'
const ALLOWED_REQUEST_HEADERS = new Set(['authorization', 'content-type'])
const ALLOWED_REQUEST_METHODS = new Set(['GET', 'POST'])

/**
 * Een preflight slaagt alleen bij een exacte origin uit de configuratie, een toegelaten methode
 * en alleen toegelaten headers. Waarom geen `*` en geen credentials: de API werkt met een
 * bearer-token in een header, niet met cookies; een vreemde site mag zelfs geen antwoord kunnen
 * lezen (ook al zou het zonder token alleen een fout zijn).
 */
export function preflight(request: Request, allowedOrigins: readonly string[]): Response {
  const origin = request.headers.get('Origin')
  const method = request.headers.get('Access-Control-Request-Method')
  const requested = request.headers.get('Access-Control-Request-Headers')
  const headersOk =
    requested === null ||
    requested
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter((h) => h !== '')
      .every((h) => ALLOWED_REQUEST_HEADERS.has(h))
  if (origin === null || !allowedOrigins.includes(origin) || method === null || !ALLOWED_REQUEST_METHODS.has(method) || !headersOk) {
    return errorResponse(new ApiError(403, 'origin-niet-toegelaten'))
  }
  return emptyResponse(204, {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': CORS_METHODS,
    'Access-Control-Allow-Headers': CORS_HEADERS,
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  })
}

/** CORS-headers voor een gewoon antwoord op een request met een toegelaten origin. */
export function withCors(response: Response, origin: string | null): Response {
  if (origin === null) return response
  response.headers.set('Access-Control-Allow-Origin', origin)
  response.headers.set('Vary', 'Origin')
  return response
}
