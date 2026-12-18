/*
 * Licentietoken ophalen bij de licentie-API (#19, spec licentietoken §6).
 *
 * Privacy (ADR-0001): het request bevat alleen het SSO-token in de header Authorization. Geen
 * body, geen cookies, geen referrer, geen inhoud, namen, e-mailadressen of plan-ID's.
 * Het domein staat al in connect-src van de CSP; er komt geen nieuw domein bij (ADR-0010).
 */
import { LicenseError } from './types'

export const LICENSE_API_BASE = 'https://api.binnenzak.be'
/**
 * Het pad van het token-endpoint. #18 (de OpenAPI) beslist; architectuur §7.6 noemt een ander
 * pad. Alleen hier aanpassen.
 */
export const LICENSE_TOKEN_PATH = '/v1/token'
export const FETCH_TIMEOUT_MS = 10_000
/** Een antwoord met alleen een token is nooit groter; meer lezen we niet in. */
export const MAX_RESPONSE_BYTES = 8 * 1024

export interface FetchLicenseOptions {
  /**
   * Standaard de `fetch` van de browser, pas opgezocht bij het verzoek (zodat een test hem kan
   * vervangen). Waarom hier een standaard (#187): de apps en @binnenzak/ui mogen zelf geen
   * netwerknaam bevatten (ESLint, privacy-guard). De enige verwijzing naar `fetch` blijft zo in
   * dit pakket, dat het verzoek zelf vastlegt (alleen Authorization, geen body, ADR-0001).
   */
  fetch?: typeof fetch
  /** Het toegangstoken voor onze API, uit de aanmelding (MSAL). */
  getSsoToken: () => Promise<string>
  baseUrl?: string
  signal?: AbortSignal
}

/** Alleen een https-origin, zonder pad: zo kan een fout in de config de token niet elders heen sturen. */
function checkBaseUrl(baseUrl: string): string {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    throw new Error('Ongeldige baseUrl voor de licentie-API.')
  }
  if (url.protocol !== 'https:' || url.origin !== baseUrl.replace(/\/$/, '')) throw new Error('Ongeldige baseUrl voor de licentie-API.')
  return url.origin
}

/** Leest hoogstens `max` bytes; meer is een fout, zonder de rest binnen te halen. */
async function readLimited(response: Response, max: number): Promise<string> {
  const length = Number(response.headers.get('Content-Length'))
  if (Number.isFinite(length) && length > max) throw new LicenseError('server-fout')
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      void reader.cancel().catch(() => {})
      throw new LicenseError('server-fout')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    bytes.set(c, offset)
    offset += c.byteLength
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

/**
 * Haalt een nieuwe token op en geeft de ruwe tekst terug. Verifieert niet: dat doet
 * `verifyLicenseToken`. Gooit `LicenseError` met `netwerk`, `server-weigert` of `server-fout`.
 */
export async function fetchLicenseToken({
  fetch: doFetch = (...args) => globalThis.fetch(...args),
  getSsoToken,
  baseUrl = LICENSE_API_BASE,
  signal,
}: FetchLicenseOptions): Promise<string> {
  const origin = checkBaseUrl(baseUrl)
  let sso: string
  try {
    sso = await getSsoToken()
  } catch {
    // Niet aangemeld of geen token: geen request. Telt als een mislukte vernieuwing (geen melding).
    throw new LicenseError('netwerk')
  }
  // Een lege waarde of een regeleinde zou een kapotte of geïnjecteerde header geven.
  if (typeof sso !== 'string' || sso.length === 0 || /[\r\n]/.test(sso)) throw new LicenseError('netwerk')

  // Al afgebroken (bv. de app sluit): geen request meer sturen.
  if (signal?.aborted) throw new LicenseError('netwerk')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    let response: Response
    try {
      response = await doFetch(`${origin}${LICENSE_TOKEN_PATH}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sso}` },
        credentials: 'omit',
        cache: 'no-store',
        // Een redirect zou het SSO-token naar een andere plek kunnen sturen.
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      })
    } catch {
      throw new LicenseError('netwerk')
    }
    if (response.status === 401 || response.status === 403) throw new LicenseError('server-weigert')
    if (response.status !== 200) throw new LicenseError('server-fout')
    const type = response.headers.get('Content-Type') ?? ''
    if (!/^application\/json(\s*;|$)/i.test(type)) throw new LicenseError('server-fout')
    let text: string
    try {
      text = await readLimited(response, MAX_RESPONSE_BYTES)
    } catch (error) {
      if (error instanceof LicenseError) throw error
      // Afgebroken tijdens het lezen (time-out) of ongeldige UTF-8.
      throw new LicenseError(controller.signal.aborted ? 'netwerk' : 'server-fout')
    }
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      throw new LicenseError('server-fout')
    }
    // Exact `{ "token": "<jwt>" }`: een extra veld wijst op een andere API-versie of een fout.
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new LicenseError('server-fout')
    const keys = Object.keys(body)
    const token = (body as { token?: unknown }).token
    if (keys.length !== 1 || keys[0] !== 'token' || typeof token !== 'string') throw new LicenseError('server-fout')
    return token
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}
