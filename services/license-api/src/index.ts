/*
 * Entry van het Edge Script bij Bunny.net (#18, spec licentie-API §8, B-23, ADR-0010).
 *
 * Wat hier staat, is het enige stuk dat van de runtime afhangt. Alles daarachter (app.ts) draait
 * in de tests met exact dezelfde code.
 *
 * Nog te verifiëren bij Bunny (spec open vraag 3 en 6, register Q-03), daarom bewust defensief:
 * - de API om een handler te registreren: we gebruiken de globale `Bunny.v1.serve` van de runtime,
 *   en NIET de SDK van een CDN (`https://esm.sh/@bunny.net/edgescript-sdk`): dat zou code van een
 *   derde laden bij elke start, wat ADR-0001 en ADR-0010 uitsluiten;
 * - hoe variabelen en secrets binnenkomen (`process.env` of `Deno.env`);
 * - welke header het IP van de client draagt;
 * - de databaseclient: src/db/bunny.ts bestaat nog niet. Tot de verificatie (open vraag 3) is de
 *   repository `null`, en geeft elk request 503. Dat is de bedoeling: de API kan niet per
 *   vergissing live gaan zonder geverifieerde, Europese database.
 */
import { createApp } from './app'
import type { Repository } from './db/repository'

type Env = Record<string, string | undefined>

interface BunnyRuntime {
  v1?: { serve?: (handler: (request: Request) => Promise<Response>) => void }
}

function readEnv(): Env {
  const g = globalThis as { process?: { env?: Env }; Deno?: { env?: { toObject?: () => Env } } }
  if (g.process?.env) return g.process.env
  const fromDeno = g.Deno?.env?.toObject?.()
  return fromDeno ?? {}
}

/**
 * Het IP van de client, alleen voor de rate limiting in het geheugen (spec §7.2). Waarom alleen
 * deze header: Bunny zet hem zelf aan de rand; een header die de client zelf kan meesturen
 * (X-Forwarded-For) zou de limiet omzeilbaar maken. Nog te bevestigen bij Bunny.
 */
function clientIp(request: Request): string | null {
  const ip = request.headers.get('CDN-ClientIP')
  return ip !== null && /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null
}

/** Pas na open vraag 3: de client voor Bunny Database (of de terugval bij Scaleway). */
function createRepository(_env: Env): Repository | null {
  void _env
  return null
}

const env = readEnv()
const app = createApp({
  env,
  repository: createRepository(env),
  // Alleen voor de JWKS van Microsoft (entra.ts zet zelf de URL vast).
  fetch: (input, init) => fetch(input, init),
})

export const handler = (request: Request): Promise<Response> => app.handle(request, { clientIp: clientIp(request) })

const bunny = (globalThis as { Bunny?: BunnyRuntime }).Bunny
if (typeof bunny?.v1?.serve === 'function') bunny.v1.serve(handler)
