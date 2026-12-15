/*
 * De licentie-API als één functie `Request -> Response` (#18, spec licentie-API §2–§7).
 *
 * Los van de runtime (Bunny Edge Scripting, zie index.ts), zodat de tests exact dezelfde code
 * draaien met node:sqlite, een nep-JWKS van Microsoft en een vaste klok.
 *
 * Volgorde per request, bewust van goedkoop naar duur, en niets schrijven vóór alles gecontroleerd is:
 *  1. groottes (413/431), zonder iets te lezen;
 *  2. configuratie (503, fail closed);
 *  3. pad (404), preflight, methode (405), origin (403);
 *  4. rate limit per IP in het geheugen (429), vóór elke dure stap;
 *  5. queryparameters, pad-ID en body (400/413/415): strikte whitelist;
 *  6. Entra-token (401/503), app-rol (403), tenant (403, en dan wordt er niets bewaard);
 *  7. rate limit per gebruiker in de database (429);
 *  8. het endpoint zelf, daarna eventueel de opruiming.
 *
 * Het interne endpoint (`role: 'dienst'`, #20, ADR-0013) volgt een aparte tak: elke `Origin` en
 * elke preflight geeft 403 (stap 3), en in plaats van stap 6 en 7 komen de dienstsleutel (503 als
 * die niet geconfigureerd is, anders 401) en een eigen limiet per sleutel. Nooit een Entra-token.
 */
import { LICENSE_ISSUER } from '@binnenzak/license'
import defaultJwksText from '@binnenzak/license/jwks.json?raw'
import openapiText from '../openapi.yaml?raw'
import { publiekeOpenapi } from './openapiPubliek'
import { ApiError, errorResponse, isApiError, jsonResponse, preflight, withCors, yamlResponse } from './http'
import { matchPath, type Route } from './routes'
import { DEFAULT_LIMIT } from './routes'
import { checkBody, checkSeatId, checkSizes, parseQuery, readBody } from './validate'
import { loadConfig, type Config } from './config'
import { createEntraVerifier, type EntraVerifier } from './entra'
import { createSigner, type Signer } from './sign'
import { tokenTerms, isoDate } from './token'
import { DatabaseUnavailable, type Repository } from './db/repository'
import { errorName, formatConfigLog, formatRequestLog, importPepper, tenantRef, type LogSink } from './log'
import { checkServiceLimit, checkUserLimit, createIpLimiter, type IpLimiter } from './ratelimit'
import { createCleanup, dayStamp, minuteStamp, type Cleanup } from './cleanup'
import { getTenant, listAudit, listSeats, releaseSeat } from './admin'
import { checkServiceKey, listTierAggregates, serviceKeyDigest, serviceKeyRef } from './intern'

const openapiPubliekText = publiekeOpenapi(openapiText)

export interface AppDeps {
  /** Variabelen en secrets van het Edge Script (spec §9). */
  env: Readonly<Record<string, string | undefined>>
  /** null: geen databaseverbinding geconfigureerd (503). */
  repository: Repository | null
  /** Alleen voor de JWKS van Microsoft. */
  fetch: typeof fetch
  /** Klok in milliseconden; standaard Date.now. */
  now?: () => number
  log?: LogSink
  /** Standaard packages/license/jwks.json, byte voor byte meegebouwd. */
  licenseJwksText?: string
}

export interface RequestContext {
  /** Het IP van de client, alleen voor laag 1 van de rate limiting. Nooit bewaard of gelogd. */
  clientIp: string | null
}

interface Ready {
  config: Config
  repo: Repository
  pepperKey: CryptoKey
  entra: EntraVerifier
  signer: Signer | null
  ipLimiter: IpLimiter
  cleanup: Cleanup
  /** HMAC van de dienstsleutel; null = niet of ongeldig geconfigureerd (alleen het interne endpoint 503). */
  service: { digest: Uint8Array; ref: string } | null
}

export interface App {
  handle(request: Request, context?: RequestContext): Promise<Response>
}

export function createApp(deps: AppDeps): App {
  const now = deps.now ?? Date.now
  const log: LogSink = deps.log ?? ((line) => console.log(line))
  const jwksText = deps.licenseJwksText ?? defaultJwksText
  let ready: Promise<Ready | null> | null = null
  let migrated: Promise<void> | null = null

  async function init(): Promise<Ready | null> {
    const result = loadConfig(deps.env)
    const t = Math.floor(now() / 1000)
    if (!result.ok) {
      log(formatConfigLog(t, result.missing))
      return null
    }
    if (deps.repository === null) {
      log(formatConfigLog(t, 'DATABASE_URL'))
      return null
    }
    const { config } = result
    let signer: Signer | null = null
    try {
      signer = await createSigner(config.signingJwk, jwksText)
    } catch {
      // Geen 503 voor alles: de beheerder moet de status kunnen zien. Alleen /v1/token faalt
      // (spec §4.2), en de smoketest na de deploy wordt rood.
      log(formatConfigLog(t, 'LICENSE_SIGNING_JWK'))
    }
    const pepperKey = await importPepper(config.logPepper)
    // Alleen de HMAC blijft in het geheugen, niet de sleutel zelf: zo kan ze niet per vergissing in
    // een object belanden dat gelogd of geserialiseerd wordt.
    let service: Ready['service'] = null
    if (config.serviceKey !== null) {
      const digest = await serviceKeyDigest(pepperKey, config.serviceKey)
      service = { digest, ref: serviceKeyRef(digest) }
    } else if (config.serviceKeyState === 'ongeldig') {
      // Gezet maar ongeldig is een fout van een mens: één logregel met de naam, nooit de waarde.
      // Niet gezet is normaal tot de meldingsdienst live gaat (#101): dan geen log.
      log(formatConfigLog(t, 'MELDINGEN_DIENSTSLEUTEL'))
    }
    return {
      config,
      repo: deps.repository,
      pepperKey,
      entra: createEntraVerifier({ audience: config.entraAudience, fetch: deps.fetch, now }),
      signer,
      ipLimiter: createIpLimiter(pepperKey, now),
      cleanup: createCleanup(deps.repository, now),
      service,
    }
  }

  function migrate(repo: Repository): Promise<void> {
    if (!migrated) {
      migrated = repo.migrate().catch((e) => {
        migrated = null
        throw e
      })
    }
    return migrated
  }

  async function handle(request: Request, context: RequestContext = { clientIp: null }): Promise<Response> {
    const started = Date.now()
    const entry = { route: '?', tr: undefined as string | undefined, error: undefined as string | undefined }
    let allowedOrigin: string | null = null
    let response: Response
    let app: Ready | null = null
    try {
      checkSizes(request)
      ready ??= init()
      app = await ready
      if (app === null) throw new ApiError(503, 'tijdelijk-niet-beschikbaar')

      const url = new URL(request.url)
      const { routes, pathId } = matchPath(url.pathname)
      if (routes.length === 0) throw new ApiError(404, 'niet-gevonden')
      entry.route = routes[0].template
      // Server naar server (ADR-0013): een browser heeft hier niets te zoeken. Geen preflight,
      // geen Origin, geen CORS-headers, ook niet voor de eigen app-origins.
      const internal = routes.some((r) => r.role === 'dienst')
      if (internal && (request.method === 'OPTIONS' || request.headers.get('Origin') !== null)) {
        throw new ApiError(403, 'origin-niet-toegelaten')
      }
      if (request.method === 'OPTIONS') {
        response = preflight(request, app.config.allowedOrigins)
      } else {
        const route = routes.find((r) => r.method === request.method)
        if (!route) {
          const allow = [...new Set(routes.map((r) => r.method)), 'OPTIONS'].join(', ')
          throw new ApiError(405, 'methode-niet-toegelaten', { Allow: allow })
        }
        const origin = request.headers.get('Origin')
        if (route.id !== 'jwks' && origin !== null) {
          if (!app.config.allowedOrigins.includes(origin)) throw new ApiError(403, 'origin-niet-toegelaten')
          allowedOrigin = origin
        }
        response = await handleRoute(app, request, url, route, pathId, context, entry)
      }
    } catch (e) {
      if (isApiError(e)) {
        response = errorResponse(e)
      } else if (e instanceof DatabaseUnavailable) {
        entry.error = errorName(e)
        response = errorResponse(new ApiError(503, 'tijdelijk-niet-beschikbaar'))
      } else {
        // Alleen het type van de fout, nooit de boodschap of de stack (spec §7.1).
        entry.error = errorName(e)
        response = errorResponse(new ApiError(500, 'interne-fout'))
      }
    }
    response = withCors(response, allowedOrigin)
    // Opruimen na een geslaagd antwoord, hoogstens één keer per uur per isolate (spec §5.5).
    if (app !== null && migrated !== null && response.status >= 200 && response.status < 300) await app.cleanup.maybeRun()
    log(
      formatRequestLog({
        t: Math.floor(now() / 1000),
        m: request.method,
        r: entry.route,
        s: response.status,
        ms: Date.now() - started,
        tr: entry.tr,
        e: entry.error,
      }),
    )
    return response
  }

  async function handleRoute(
    app: Ready,
    request: Request,
    url: URL,
    route: Route,
    pathId: string | undefined,
    context: RequestContext,
    entry: { tr: string | undefined },
  ): Promise<Response> {
    await app.ipLimiter.check(context.clientIp)
    const query = parseQuery(url, route)
    const seatId = route.id === 'release' ? checkSeatId(pathId) : undefined
    checkBody(request.method, request.headers.get('Content-Type'), await readBody(request))

    if (route.id === 'jwks') {
      // Byte voor byte het meegebouwde bestand: de app en de API vertrouwen dezelfde sleutels.
      return jsonResponse(200, jwksText, { 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' })
    }
    if (route.id === 'openapi') {
      // Het bestand uit de repo zonder het interne endpoint van de meldingsdienst (#118, B-43):
      // geen inhoud, geen authenticatie, geen extra aanvalsoppervlak.
      return yamlResponse(openapiPubliekText, { 'Cache-Control': 'public, max-age=3600' })
    }
    if (route.id === 'token' && app.signer === null) throw new ApiError(503, 'tijdelijk-niet-beschikbaar')

    if (route.role === 'dienst') {
      // Fail closed voor alleen deze route: zonder geldige sleutel in de configuratie bestaat er
      // geen manier om binnen te raken, en de rest van de API blijft werken.
      if (app.service === null) throw new ApiError(503, 'tijdelijk-niet-beschikbaar')
      await checkServiceKey(app.pepperKey, app.service.digest, request.headers.get('Authorization'))
      await migrate(app.repo)
      const nowSec = Math.floor(now() / 1000)
      // Pas na de sleutel: ongeldige pogingen schrijven niets in de database (laag 1 geldt wel).
      await checkServiceLimit(app.repo, app.pepperKey, app.service.ref, nowSec)
      // Geen `tr` in de log: het antwoord gaat over meerdere tenants.
      const limit = typeof query.limit === 'number' ? query.limit : (DEFAULT_LIMIT[route.id] ?? 0)
      const cursor = typeof query.cursor === 'string' ? query.cursor : undefined
      return jsonResponse(200, JSON.stringify(await listTierAggregates(app.repo, nowSec, limit, cursor)))
    }

    const identity = await app.entra.verify(request.headers.get('Authorization'))
    if (route.role === null || !identity.roles.includes(route.role)) throw new ApiError(403, 'geen-app-rol')
    await migrate(app.repo)
    const tenant = await app.repo.findTenant('entra', identity.tid)
    // Onbekende tenant: niets bewaren, ook geen rate-limitteller of auditregel (E10).
    if (tenant === null) throw new ApiError(403, 'tenant-onbekend')
    entry.tr = await tenantRef(app.pepperKey, tenant.id)
    const nowMs = now()
    const nowSec = Math.floor(nowMs / 1000)
    await checkUserLimit(app.repo, app.pepperKey, route.id === 'token' ? 'token' : 'admin', tenant.id, identity.oid, nowSec)

    const limit = typeof query.limit === 'number' ? query.limit : (DEFAULT_LIMIT[route.id] ?? 0)
    const cursor = typeof query.cursor === 'string' ? query.cursor : undefined
    let body: unknown
    switch (route.id) {
      case 'token': {
        const today = isoDate(nowSec)
        const sub = await app.repo.currentSubscription(tenant.id, today)
        if (sub === null) throw new ApiError(403, 'geen-abonnement')
        const terms = tokenTerms(sub, nowSec)
        // Verlopen: geen seat bezetten of bijwerken (L4).
        if (!terms.ok) throw new ApiError(403, 'licentie-verlopen')
        // Geen blokkering op het aantal seats (B-11, ADR-0005 punt 5): tellen en melden is #20.
        // Alleen de dag in de auditregel, nooit het tijdstip van aanmelding (spec §5.2, #96).
        await app.repo.occupySeat(tenant.id, identity.oid, today, dayStamp(today))
        const token = await (app.signer as Signer).sign({
          iss: LICENSE_ISSUER,
          sub: identity.oid,
          tid: identity.tid,
          apps: sub.apps,
          tier: sub.tier,
          deviceMode: tenant.deviceMode,
          features: sub.features,
          iat: nowSec,
          exp: terms.exp,
          graceUntil: terms.graceUntil,
        })
        body = { token }
        break
      }
      case 'tenant':
        body = await getTenant(app.repo, tenant, nowSec)
        break
      case 'seats':
        body = await listSeats(app.repo, tenant, nowSec, limit, cursor)
        break
      case 'release':
        body = await releaseSeat(app.repo, tenant, identity.oid, seatId as string, nowSec, minuteStamp(nowMs))
        break
      case 'audit':
        body = await listAudit(app.repo, tenant, limit, cursor)
        break
    }
    return jsonResponse(200, JSON.stringify(body))
  }

  return { handle }
}
