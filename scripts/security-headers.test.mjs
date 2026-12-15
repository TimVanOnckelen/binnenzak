// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  ConfigFout,
  HEADERS_PAD,
  altSvcNoemtAndereHost,
  cacheControlVoor,
  controleerLive,
  controleerMetaCsp,
  edgeRuleUrls,
  headersVoorPad,
  indexBestanden,
  laadSecurityHeaders,
  leesArgumenten,
  metaCsp,
  parseCsp,
  valideerSecurityHeaders,
  verbodenLiveHeaders,
  vergelijkHeaders,
} from './security-headers.mjs'

// Bewaakt #2: de headers in hosting/security-headers.json zijn de enige bron voor vite preview,
// voor de Edge Rules van Bunny en voor de controle na elke deploy. Het bestand is onze eigen
// configuratie, maar het belandt in HTTP-headers: een fout (een regeleinde, een lege waarde)
// mag niet stil doorgaan.

const GELDIG = {
  headers: { 'Content-Security-Policy': "default-src 'self'", 'X-Frame-Options': 'DENY' },
  cache: [
    { patroon: '/', cacheControl: 'no-cache' },
    { patroon: '/assets/*', cacheControl: 'public, max-age=31536000, immutable' },
    { patroon: '*', cacheControl: 'public, max-age=300' },
  ],
}

describe('valideerSecurityHeaders', () => {
  it('aanvaardt een geldige configuratie', () => {
    expect(valideerSecurityHeaders(GELDIG).headers['X-Frame-Options']).toBe('DENY')
  })

  it.each([
    ['geen object', null],
    ['een array', []],
    ['geen headers', { cache: GELDIG.cache }],
    ['een lege cache', { headers: GELDIG.headers, cache: [] }],
    ['lege headers', { ...GELDIG, headers: {} }],
    ['een waarde die geen string is', { ...GELDIG, headers: { 'X-Frame-Options': 1 } }],
    ['een lege waarde', { ...GELDIG, headers: { 'X-Frame-Options': '  ' } }],
    // Header-injectie: een regeleinde zou een extra header of een gesplitst antwoord geven.
    ['een regeleinde in een waarde', { ...GELDIG, headers: { 'X-Frame-Options': 'DENY\r\nSet-Cookie: a=b' } }],
    ['een controleteken in een waarde', { ...GELDIG, headers: { 'X-Frame-Options': 'DE\u0000NY' } }],
    ['een ongeldige headernaam', { ...GELDIG, headers: { 'X Frame': 'DENY' } }],
    ['een dubbele headernaam (hoofdletters)', { ...GELDIG, headers: { 'x-frame-options': 'DENY', 'X-Frame-Options': 'DENY' } }],
    ['Cache-Control bij de headers', { ...GELDIG, headers: { 'Cache-Control': 'no-store' } }],
    ['een cacheregel zonder patroon', { ...GELDIG, cache: [{ cacheControl: 'no-cache' }, ...GELDIG.cache] }],
    ['een patroon zonder slash', { ...GELDIG, cache: [{ patroon: 'assets/*', cacheControl: 'x' }, ...GELDIG.cache] }],
    ['een wildcard midden in een patroon', { ...GELDIG, cache: [{ patroon: '/a*b', cacheControl: 'x' }, ...GELDIG.cache] }],
    ['een regeleinde in cacheControl', { ...GELDIG, cache: [{ patroon: '/', cacheControl: 'no-cache\nX: y' }, { patroon: '*', cacheControl: 'x' }] }],
    ['geen vangregel * als laatste', { ...GELDIG, cache: GELDIG.cache.slice(0, 2) }],
    ['onbekende sleutels', { ...GELDIG, extra: true }],
  ])('weigert %s', (_naam, json) => {
    expect(() => valideerSecurityHeaders(json)).toThrow(ConfigFout)
  })
})

describe('laadSecurityHeaders', () => {
  it('laadt het echte bestand zonder fouten', () => {
    const { headers, cache } = laadSecurityHeaders()
    expect(headers['Content-Security-Policy']).toContain("default-src 'self'")
    // Geen cacheregels meer: de Pull Zone regelt de cachetijd (docs/hosting/bunny.md).
    expect(cache).toEqual([])
  })
})

describe('parseCsp', () => {
  it('splitst directives en bronnen, ongevoelig voor witruimte en hoofdletters van de directive', () => {
    const csp = parseCsp("  Default-Src 'self' ;img-src 'self'  data: ;; ")
    expect([...csp.keys()]).toEqual(['default-src', 'img-src'])
    expect(csp.get('img-src')).toEqual(["'self'", 'data:'])
  })

  it('weigert een directive die twee keer voorkomt (de browser negeert de tweede stil)', () => {
    expect(() => parseCsp("img-src 'self'; img-src *")).toThrow(ConfigFout)
  })
})

describe('cacheControlVoor', () => {
  const cache = GELDIG.cache
  it.each([
    ['/', 'no-cache'],
    ['/assets/index-abc.js', 'public, max-age=31536000, immutable'],
    ['/assets/sub/x.css', 'public, max-age=31536000, immutable'],
    ['/vite.svg', 'public, max-age=300'],
    ['/assetsx.js', 'public, max-age=300'],
    ['/index.html', 'public, max-age=300'],
  ])('%s → %s', (pad, verwacht) => {
    expect(cacheControlVoor(pad, cache)).toBe(verwacht)
  })

  it('negeert de querystring', () => {
    expect(cacheControlVoor('/?x=1', cache)).toBe('no-cache')
  })
})

describe('vergelijkHeaders', () => {
  it('vindt niets bij gelijke headers, ongeacht hoofdletters en extra witruimte', () => {
    const ontvangen = new Headers({ 'content-security-policy': "default-src  'self'", 'x-frame-options': 'DENY' })
    expect(vergelijkHeaders(GELDIG.headers, ontvangen)).toEqual([])
  })

  it('meldt een ontbrekende en een afwijkende header, zonder de ontvangen waarde te tonen', () => {
    const ontvangen = new Headers({ 'x-frame-options': 'SAMEORIGIN' })
    const afwijkingen = vergelijkHeaders(GELDIG.headers, ontvangen)
    expect(afwijkingen).toHaveLength(2)
    expect(afwijkingen.join('\n')).toMatch(/Content-Security-Policy.*ontbreekt/)
    expect(afwijkingen.join('\n')).toMatch(/X-Frame-Options.*wijkt af/)
  })

  it('meldt een header die twee keer gezet is (twee Edge Rules voor dezelfde header)', () => {
    const ontvangen = new Headers()
    ontvangen.append('x-frame-options', 'DENY')
    ontvangen.append('x-frame-options', 'DENY')
    ontvangen.set('content-security-policy', "default-src 'self'")
    expect(vergelijkHeaders(GELDIG.headers, ontvangen)).toHaveLength(1)
  })
})

describe('controleerLive', () => {
  const config = valideerSecurityHeaders(GELDIG)
  const antwoord = (pad) =>
    new Response('', {
      status: 200,
      headers: { ...config.headers, 'Cache-Control': cacheControlVoor(pad, config.cache) },
    })

  it('is groen als alle paden de verwachte headers en cache geven', async () => {
    const fetchStub = async (url) => antwoord(new URL(url).pathname)
    const fouten = await controleerLive('https://app.binnenzak.example', { config, paden: ['/', '/assets/a.js'], fetch: fetchStub })
    expect(fouten).toEqual([])
  })

  it('meldt een verkeerde Cache-Control en een foute status', async () => {
    const fetchStub = async (url) => {
      const pad = new URL(url).pathname
      if (pad === '/') return new Response('', { status: 200, headers: { ...config.headers, 'Cache-Control': 'max-age=86400' } })
      return new Response('', { status: 404, headers: config.headers })
    }
    const fouten = await controleerLive('https://app.binnenzak.example', { config, paden: ['/', '/assets/a.js'], fetch: fetchStub })
    expect(fouten.join('\n')).toMatch(/\/ .*Cache-Control/)
    expect(fouten.join('\n')).toMatch(/\/assets\/a\.js.*404/)
  })

  it('weigert een adres zonder https', async () => {
    await expect(controleerLive('http://app.binnenzak.example', { config, paden: ['/'], fetch: async () => antwoord('/') })).rejects.toThrow(ConfigFout)
  })

  it('volgt geen redirect naar een andere host', async () => {
    const fetchStub = async () => new Response('', { status: 301, headers: { Location: 'https://elders.example/' } })
    const fouten = await controleerLive('https://app.binnenzak.example', { config, paden: ['/'], fetch: fetchStub })
    expect(fouten.join('\n')).toMatch(/301/)
  })
})

// #110, review: L2 moet ook falen op headers die live extra meekomen. Een Bunny-functie of een
// vergeten Edge Rule kan een cookie, een rapportage-eindpunt of een preconnect toevoegen; dat zit
// niet in het headersbestand, dus H3/H4 van de site-guard zien het niet, en een NEL-rapport of
// een preconnect verschijnt niet als verzoek in Playwright (L3).
describe('verbodenLiveHeaders en controleerLive met streng', () => {
  const config = valideerSecurityHeaders({ headers: GELDIG.headers })
  const met = (extra) => async () => new Response('', { status: 200, headers: { ...config.headers, ...extra } })

  it.each([
    ['Set-Cookie', '__bunny=abc; Path=/'],
    ['NEL', '{"report_to":"x","max_age":1}'],
    ['Report-To', '{"group":"x","endpoints":[{"url":"https://r.example.org"}]}'],
    ['Reporting-Endpoints', 'x="https://r.example.org"'],
    ['Link', '<https://x.example.org>; rel=preconnect'],
    ['Refresh', '0; url=https://x.example.org'],
    ['Access-Control-Allow-Origin', '*'],
    ['Access-Control-Allow-Credentials', 'true'],
    ['Content-Security-Policy-Report-Only', "default-src 'none'; report-uri https://r.example.org"],
    ['Clear-Site-Data', '"cookies"'],
    ['Speculation-Rules', '"https://x.example.org/regels.json"'],
  ])('streng: %s live faalt, met naam en pad maar zonder waarde', async (naam, waarde) => {
    const fouten = await controleerLive('https://site.binnenzak.example', { config, paden: ['/'], fetch: met({ [naam]: waarde }), streng: true })
    expect(fouten.some((f) => f.startsWith(`/ ${naam.toLowerCase()}: verboden`))).toBe(true)
    // Geen waarde, geen host uit de header in de CI-log.
    expect(fouten.join('\n')).not.toContain(waarde)
    expect(fouten.join('\n')).not.toMatch(/example\.org/)
  })

  it('streng: zonder extra headers is het groen', async () => {
    expect(await controleerLive('https://site.binnenzak.example', { config, paden: ['/'], fetch: met({}), streng: true })).toEqual([])
  })

  it('streng: gewone CDN-headers (server, cdn-cache, date, etag) zijn geen fout', async () => {
    const extra = { Server: 'BunnyCDN-DE1', 'CDN-Cache': 'HIT', ETag: '"x"', 'Last-Modified': 'Tue, 15 Dec 2026 10:00:00 GMT' }
    expect(await controleerLive('https://site.binnenzak.example', { config, paden: ['/'], fetch: met(extra), streng: true })).toEqual([])
  })

  it('zonder streng blijft de controle van de app zoals voorheen', async () => {
    expect(await controleerLive('https://app.binnenzak.example', { config, paden: ['/'], fetch: met({ 'Set-Cookie': 'a=b' }) })).toEqual([])
  })

  it('verbodenLiveHeaders kijkt naar namen, ongeacht hoofdletters', () => {
    const h = new Headers({ 'set-cookie': 'a=b', LINK: '</x>; rel=preload', 'X-Frame-Options': 'DENY' })
    expect(verbodenLiveHeaders(h)).toEqual(['link', 'set-cookie'])
  })
})

// #110, tweede review: de denylist moet ook gelden op een echt 404-antwoord van de Pull Zone.
// Een Edge Rule of foutpagina van Bunny die alleen op een 404 een NEL- of Report-To-header zet,
// laat de browser rapporten (IP, URL, tijdstip) buiten binnenzak.be sturen; L3 ziet dat niet.
describe('controleerLive met foutPaden (echt 404-antwoord)', () => {
  const config = valideerSecurityHeaders({ headers: GELDIG.headers })
  const BASIS = 'https://site.binnenzak.example'
  // De body van onze eigen dist/404.html in deze tests, en zijn SHA-256 zoals de manifeststap
  // van deploy-site.yml die met sha256sum berekent.
  const EIGEN_404 = '<!doctype html><title>Pagina niet gevonden</title><p>Deze pagina bestaat niet.</p>\n'
  const SHA = createHash('sha256').update(EIGEN_404).digest('hex')
  const stub = (status, extra = {}, body = EIGEN_404) => async () => new Response(body, { status, headers: extra })
  const opties = (fetch, meer = {}) => ({ config, paden: [], foutPaden: ['/bestaat-niet'], fetch, streng: true, foutSha256: SHA, ...meer })

  it('groen: een 404 met onze eigen 404.html en zonder verboden headers, ook zonder de verwachte headers', async () => {
    expect(await controleerLive(BASIS, opties(stub(404, { Server: 'BunnyCDN-DE1' })))).toEqual([])
  })

  it.each([
    ['NEL', '{"report_to":"x","max_age":1}'],
    ['Report-To', '{"group":"x","endpoints":[{"url":"https://r.example.org"}]}'],
    ['Reporting-Endpoints', 'x="https://r.example.org"'],
    ['Content-Security-Policy-Report-Only', "default-src 'none'; report-uri https://r.example.org"],
    ['Set-Cookie', '__bunny=abc; Path=/'],
    ['Speculation-Rules', '"https://r.example.org/regels.json"'],
  ])('rood: %s op het 404-antwoord, met pad en naam maar zonder waarde', async (naam, waarde) => {
    const fouten = await controleerLive(BASIS, opties(stub(404, { [naam]: waarde })))
    expect(fouten.some((f) => f.startsWith(`/bestaat-niet ${naam.toLowerCase()}: verboden`))).toBe(true)
    expect(fouten.join('\n')).not.toContain(waarde)
    expect(fouten.join('\n')).not.toMatch(/example\.org/)
  })

  // #110, derde review: zonder deze vergelijking is "het is onze eigen statische 404.html" een
  // aanname. Een foutpagina van Bunny die een script of afbeelding van een ander domein laadt,
  // zou anders groen blijven.
  it('rood: een andere body op het foutpad (bv. de foutpagina van Bunny), zonder de body in de melding', async () => {
    const vreemd = '<!doctype html><img src="https://cdn.example.org/logo.png"><p>404 Not Found</p>'
    const fouten = await controleerLive(BASIS, opties(stub(404, {}, vreemd)))
    expect(fouten.join('\n')).toMatch(/\/bestaat-niet .*niet gelijk aan dist\/404\.html/)
    expect(fouten.join('\n')).not.toMatch(/example\.org|Not Found|<img/)
  })

  it('rood: een lege body op het foutpad', async () => {
    const fouten = await controleerLive(BASIS, opties(stub(404, {}, null)))
    expect(fouten.join('\n')).toMatch(/niet gelijk aan dist\/404\.html/)
  })

  it('rood: een body groter dan de grens wordt niet volledig gelezen en faalt', async () => {
    const groot = 'x'.repeat(2 * 1024 * 1024)
    const fouten = await controleerLive(BASIS, opties(stub(404, {}, groot)))
    expect(fouten.join('\n')).toMatch(/\/bestaat-niet .*te groot/)
  })

  it('ook de verboden headers worden gemeld als de body afwijkt (beide fouten zichtbaar)', async () => {
    const fouten = await controleerLive(BASIS, opties(stub(404, { NEL: '{}' }, 'anders')))
    expect(fouten.some((f) => f.startsWith('/bestaat-niet nel: verboden'))).toBe(true)
    expect(fouten.some((f) => /niet gelijk aan dist\/404\.html/.test(f))).toBe(true)
  })

  it('rood: een foutpad dat 200 geeft (dan controleren we het 404-antwoord niet echt)', async () => {
    const fouten = await controleerLive(BASIS, opties(stub(200)))
    expect(fouten.join('\n')).toMatch(/\/bestaat-niet gaf status 200, verwacht 404/)
  })

  it('rood: een foutpad dat doorverwijst (een redirect verbergt het 404-antwoord)', async () => {
    const fouten = await controleerLive(BASIS, opties(stub(302, { Location: 'https://elders.example/' })))
    expect(fouten.join('\n')).toMatch(/302/)
    expect(fouten.join('\n')).not.toContain('elders.example')
  })

  it('weigert foutPaden zonder streng: zonder denylist zou het foutpad niets controleren', async () => {
    await expect(controleerLive(BASIS, opties(stub(404), { streng: false }))).rejects.toThrow(ConfigFout)
  })

  it('weigert foutPaden zonder foutSha256: zonder vergelijking blijft een vreemde foutpagina groen', async () => {
    await expect(controleerLive(BASIS, opties(stub(404), { foutSha256: undefined }))).rejects.toThrow(ConfigFout)
  })

  it.each([['te kort', 'abc'], ['hoofdletters', SHA.toUpperCase()], ['geen hex', 'z'.repeat(64)]])('weigert een foutSha256 die geen SHA-256 in kleine hex is (%s)', async (_n, sha) => {
    await expect(controleerLive(BASIS, opties(stub(404), { foutSha256: sha }))).rejects.toThrow(ConfigFout)
  })

  it('weigert een foutpad dat niet met / begint', async () => {
    await expect(controleerLive(BASIS, opties(stub(404), { foutPaden: ['x'] }))).rejects.toThrow(ConfigFout)
  })

  // Zodra vaststaat dat de Edge Rules van Bunny ook op een 404 gelden (spec website §11), zet
  // --fout-headers ook daar de verwachte headers (en dus de CSP) als eis.
  it('met foutHeaders: een 404 zonder de verwachte headers faalt, met de verwachte headers is het groen', async () => {
    const zonder = await controleerLive(BASIS, opties(stub(404), { foutHeaders: true }))
    expect(zonder.join('\n')).toMatch(/\/bestaat-niet Content-Security-Policy: ontbreekt/)
    expect(await controleerLive(BASIS, opties(stub(404, config.headers), { foutHeaders: true }))).toEqual([])
  })

  it('weigert foutHeaders zonder foutPaden: dan zou de optie stil niets doen', async () => {
    await expect(controleerLive(BASIS, opties(stub(404), { foutPaden: [], foutHeaders: true }))).rejects.toThrow(ConfigFout)
  })
})

// #110, derde review: Alt-Svc laat de browser een volgende verbinding naar een andere host
// openen, zonder dat Playwright (L3) dat als verzoek naar die host ziet. Een alternatief op
// dezelfde host (h3=":443", de gewone HTTP/3-aankondiging van een CDN) mag wel.
describe('Alt-Svc met --streng', () => {
  const config = valideerSecurityHeaders({ headers: GELDIG.headers })
  const BASIS = 'https://site.binnenzak.example'
  const met = (waarde) => async () => new Response('', { status: 200, headers: { ...config.headers, 'Alt-Svc': waarde } })

  it.each([
    ['h3=":443"; ma=86400'],
    ['h3=":443"; ma=86400, h3-29=":443"; ma=86400'],
    ['clear'],
    ['h3="site.binnenzak.example:443"'],
    ['h3="SITE.binnenzak.example:8443"; persist=1'],
  ])('groen: %s (zelfde host of clear)', async (waarde) => {
    expect(altSvcNoemtAndereHost(waarde, 'site.binnenzak.example')).toBe(false)
    expect(await controleerLive(BASIS, { config, paden: ['/'], fetch: met(waarde), streng: true })).toEqual([])
  })

  it.each([
    ['h3="alt.example.org:443"'],
    ['h3=":443", h2="alt.example.org:443"; ma=60'],
    ['h3="binnenzak.example:443"'],
    ['h3="[2001:db8::1]:443"'],
    ['h3=":443" ongeldig'],
    ['h3=alt.example.org:443'],
    [''],
  ])('rood: %s (andere host of niet te beoordelen), zonder de waarde in de melding', async (waarde) => {
    expect(altSvcNoemtAndereHost(waarde, 'site.binnenzak.example')).toBe(true)
    if (waarde === '') return // een lege header kan fetch niet als aparte waarde doorgeven
    const fouten = await controleerLive(BASIS, { config, paden: ['/'], fetch: met(waarde), streng: true })
    expect(fouten.some((f) => f.startsWith('/ alt-svc: verboden'))).toBe(true)
    expect(fouten.join('\n')).not.toMatch(/example\.org|2001:db8/)
  })

  it('rood: een Alt-Svc naar een andere host op het 404-antwoord', async () => {
    const body = 'eigen 404'
    const fouten = await controleerLive(BASIS, {
      config,
      paden: [],
      foutPaden: ['/bestaat-niet'],
      fetch: async () => new Response(body, { status: 404, headers: { 'Alt-Svc': 'h3="alt.example.org:443"' } }),
      streng: true,
      foutSha256: createHash('sha256').update(body).digest('hex'),
    })
    expect(fouten.some((f) => f.startsWith('/bestaat-niet alt-svc: verboden'))).toBe(true)
  })

  it('zonder streng blijft Alt-Svc ongemoeid (de controle van de app)', async () => {
    expect(await controleerLive('https://app.binnenzak.example', { config, paden: ['/'], fetch: met('h3="alt.example.org:443"') })).toEqual([])
  })
})

// Tweede laag (#2, review): ontbreekt de Edge Rule met de CSP, dan moet de meta-CSP in de
// build nog altijd connect-src, script-src en de rest afdwingen (architectuur §8.1).
const VOLLEDIG =
  "default-src 'self'; script-src 'self'; connect-src https://api.binnenzak.example; frame-ancestors 'none'; object-src 'none'; base-uri 'self'"

describe('metaCsp', () => {
  it('neemt elke directive over, behalve die welke een browser in een meta-tag negeert', () => {
    const meta = parseCsp(metaCsp(`${VOLLEDIG}; report-uri /r; report-to g; sandbox`))
    expect([...meta.keys()]).toEqual(['default-src', 'script-src', 'connect-src', 'object-src', 'base-uri'])
    expect(meta.get('connect-src')).toEqual(['https://api.binnenzak.example'])
  })

  it('normaliseert de witruimte', () => {
    expect(metaCsp("  default-src   'self' ;connect-src  https://a.example ")).toBe("default-src 'self'; connect-src https://a.example")
  })

  it.each([
    ['een aanhalingsteken (zou het attribuut afsluiten)', `default-src 'self' "x`],
    ['een <', "default-src 'self' <x"],
    ['een >', "default-src 'self' >x"],
    ['een &', "default-src 'self' &x"],
    ['een regeleinde', "default-src 'self'\nconnect-src *"],
  ])('weigert %s', (_naam, policy) => {
    expect(() => metaCsp(policy)).toThrow(ConfigFout)
  })

  it('weigert een policy zonder connect-src of default-src: dan beschermt de meta-tag niets', () => {
    expect(() => metaCsp("frame-ancestors 'none'")).toThrow(ConfigFout)
    expect(() => metaCsp("img-src 'self'")).toThrow(ConfigFout)
  })

  it('weigert een policy waarin connect-src ontbreekt terwijl default-src ruimer is dan self', () => {
    expect(() => metaCsp("default-src *")).toThrow(ConfigFout)
  })
})

describe('controleerMetaCsp', () => {
  const verwacht = metaCsp(VOLLEDIG)
  const tag = (inhoud) => `<meta http-equiv="Content-Security-Policy" content="${inhoud.replaceAll("'", '&#39;')}">`
  const html = (kop) => `<!doctype html><html><head><meta charset="UTF-8" />${kop}</head><body></body></html>`

  it('is groen als de build de volledige meta-CSP vóór het eerste script heeft', () => {
    const doc = html(`${tag(verwacht)}<script type="module" src="/assets/a.js"></script>`)
    expect(controleerMetaCsp(doc, VOLLEDIG)).toEqual([])
  })

  it('aanvaardt naast de volledige ook de smalle img-src-meta van index.html', () => {
    const doc = html(`${tag(verwacht)}${tag("img-src 'self' data: blob:")}<script src="/a.js"></script>`)
    expect(controleerMetaCsp(doc, VOLLEDIG)).toEqual([])
  })

  it('meldt een build zonder volledige meta-CSP', () => {
    const doc = html(`${tag("img-src 'self' data: blob:")}<script src="/a.js"></script>`)
    expect(controleerMetaCsp(doc, VOLLEDIG).join('\n')).toMatch(/ontbreekt/)
  })

  it('meldt een meta-CSP die pas na een script komt (dat script liep dan al zonder CSP)', () => {
    const doc = html(`<script src="/a.js"></script>${tag(verwacht)}`)
    expect(controleerMetaCsp(doc, VOLLEDIG).join('\n')).toMatch(/script/)
  })

  it('meldt een meta-CSP die afwijkt van de header', () => {
    const doc = html(`${tag(verwacht.replace('https://api.binnenzak.example', 'https://elders.example'))}<script src="/a.js"></script>`)
    expect(controleerMetaCsp(doc, VOLLEDIG)).not.toEqual([])
  })
})

// #110: de site heeft een eigen headersbestand (hosting/site-security-headers.json). Dezelfde
// controle na de deploy, maar met --config. Zonder --config moet alles blijven zoals voor de app.
describe('leesArgumenten (--config, #110)', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

  it('zonder --config: het bestand van de app, zoals voorheen', () => {
    const a = leesArgumenten(['--controleer', 'https://x.example', '--pad', '/a.svg'], ROOT)
    expect(a).toEqual({ modus: 'controleer', basis: 'https://x.example', paden: ['/a.svg'], configPad: HEADERS_PAD, bron: 'hosting/security-headers.json', streng: false, foutPaden: [], foutHeaders: false })
  })

  it('aanvaardt een pad met een querystring (controle-live: /?x=/sw.js, #108)', () => {
    const a = leesArgumenten(['--controleer', 'https://x.example', '--pad', '/?x=/sw.js', '--pad', '/gezinsplan/?x=/sw.js'], ROOT)
    expect(a.paden).toEqual(['/?x=/sw.js', '/gezinsplan/?x=/sw.js'])
  })

  it('met --config: het opgegeven bestand, relatief tegenover de werkmap', () => {
    const a = leesArgumenten(['--config', 'hosting/site-security-headers.json', '--controleer', 'https://x.example'], ROOT)
    expect(a.configPad).toBe(join(ROOT, 'hosting', 'site-security-headers.json'))
    expect(a.bron).toBe('hosting/site-security-headers.json')
  })

  it.each([
    ['--config zonder waarde', ['--controleer', 'https://x.example', '--config']],
    ['--config gevolgd door een andere optie', ['--config', '--controleer', 'https://x.example']],
    ['--config zonder .json', ['--config', 'hosting/x.txt', '--controleer', 'https://x.example']],
    ['--config twee keer', ['--config', 'a.json', '--config', 'b.json', '--controleer', 'https://x.example']],
    ['een onbekende optie', ['--controleer', 'https://x.example', '--zomaar']],
    ['--pad zonder waarde', ['--controleer', 'https://x.example', '--pad']],
    ['geen --controleer en geen --build', ['--config', 'a.json']],
    ['--streng twee keer', ['--streng', '--streng', '--controleer', 'https://x.example']],
    ['--streng met --build (geen live antwoord om te controleren)', ['--streng', '--build', 'dist/index.html']],
  ])('weigert %s', (_naam, args) => {
    expect(() => leesArgumenten(args, ROOT)).toThrow(ConfigFout)
  })

  const SHA = 'a'.repeat(64)

  it('--fout-pad verzamelt paden voor een echt 404-antwoord, met --fout-sha256', () => {
    const a = leesArgumenten(['--streng', '--controleer', 'https://x.example', '--fout-pad', '/a', '--fout-pad', '/b', '--fout-sha256', SHA], ROOT)
    expect(a.modus === 'controleer' && a.foutPaden).toEqual(['/a', '/b'])
    expect(a.modus === 'controleer' && a.foutSha256).toBe(SHA)
    expect(a.modus === 'controleer' && a.foutHeaders).toBe(false)
  })

  it('--fout-headers eist de verwachte headers ook op het foutpad', () => {
    const a = leesArgumenten(['--streng', '--controleer', 'https://x.example', '--fout-pad', '/a', '--fout-sha256', SHA, '--fout-headers'], ROOT)
    expect(a.modus === 'controleer' && a.foutHeaders).toBe(true)
  })

  it.each([
    ['--fout-pad zonder --streng (zonder denylist controleert het niets)', ['--controleer', 'https://x.example', '--fout-pad', '/x', '--fout-sha256', SHA]],
    ['--fout-pad zonder waarde', ['--streng', '--controleer', 'https://x.example', '--fout-pad']],
    ['--fout-pad met --build', ['--build', 'dist/index.html', '--fout-pad', '/x']],
    ['--fout-pad zonder --fout-sha256 (dan is de foutpagina niet de onze)', ['--streng', '--controleer', 'https://x.example', '--fout-pad', '/x']],
    ['--fout-sha256 zonder --fout-pad', ['--streng', '--controleer', 'https://x.example', '--fout-sha256', SHA]],
    ['--fout-sha256 die geen SHA-256 is', ['--streng', '--controleer', 'https://x.example', '--fout-pad', '/x', '--fout-sha256', 'abc']],
    ['--fout-sha256 twee keer', ['--streng', '--controleer', 'https://x.example', '--fout-pad', '/x', '--fout-sha256', SHA, '--fout-sha256', SHA]],
    ['--fout-headers zonder --fout-pad', ['--streng', '--controleer', 'https://x.example', '--fout-headers']],
    ['--fout-headers met --build', ['--build', 'dist/index.html', '--fout-headers']],
  ])('weigert %s', (_naam, args) => {
    expect(() => leesArgumenten(args, ROOT)).toThrow(ConfigFout)
  })

  it('--streng zet de live denylist aan, zonder waarde', () => {
    const a = leesArgumenten(['--config', 'hosting/site-security-headers.json', '--streng', '--controleer', 'https://x.example'], ROOT)
    expect(a.streng).toBe(true)
    expect(a.basis).toBe('https://x.example')
  })

  it('L2 in deploy-site.yml draait met --streng (anders valt de live denylist stil weg)', () => {
    const yml = readFileSync(join(ROOT, '.github', 'workflows', 'deploy-site.yml'), 'utf8')
    const regel = yml.split('\n').find((r) => r.includes('scripts/security-headers.mjs') && r.includes('--controleer'))
    expect(regel).toBeDefined()
    expect(regel).toMatch(/--config hosting\/site-security-headers\.json/)
    expect(regel).toMatch(/\s--streng\s/)
  })

  it('vergelijkHeaders noemt het juiste bestand in de melding', () => {
    const afwijkingen = vergelijkHeaders({ 'X-Frame-Options': 'DENY' }, new Headers({ 'x-frame-options': 'SAMEORIGIN' }), 'hosting/site-security-headers.json')
    expect(afwijkingen).toEqual(['X-Frame-Options: wijkt af van hosting/site-security-headers.json'])
  })

  it('de CLI laadt de config vóór er iets over het netwerk gaat: exit 2 bij een ontbrekend bestand', () => {
    let status = 0
    let stderr = ''
    try {
      execFileSync(process.execPath, [join(ROOT, 'scripts', 'security-headers.mjs'), '--config', 'bestaat-niet.json', '--controleer', 'https://binnenzak.invalid'], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (e) {
      status = e.status
      stderr = String(e.stderr)
    }
    expect(status).toBe(2)
    expect(stderr).toMatch(/configuratiefout/)
  })
})

// #108, ADR-0017: alleen /sw.js krijgt een eigen, smalle CSP. Dat staat in hetzelfde bestand
// (blok "paden"), zodat hosting/security-headers.json de enige bron blijft.
describe('paden: headers per pad (#108, ADR-0017)', () => {
  const SMAL = "default-src 'none'; connect-src 'self'"
  const metPaden = (paden) => ({ ...GELDIG, paden, hostnamen: ['app.binnenzak.example'] })

  it('aanvaardt een exact pad met alleen een eigen CSP', () => {
    const config = valideerSecurityHeaders(metPaden({ '/sw.js': { 'Content-Security-Policy': SMAL } }))
    expect(config.paden).toEqual({ '/sw.js': { 'Content-Security-Policy': SMAL } })
  })

  it('zonder "paden" is het een leeg object, zoals voorheen', () => {
    expect(valideerSecurityHeaders(GELDIG).paden).toEqual({})
  })

  it.each([
    ['een patroon met *', { '/sw*': { 'Content-Security-Policy': SMAL } }],
    ['een pad zonder /', { 'sw.js': { 'Content-Security-Policy': SMAL } }],
    ['een pad met ..', { '/../sw.js': { 'Content-Security-Policy': SMAL } }],
    ['een pad met een querystring', { '/sw.js?x=1': { 'Content-Security-Policy': SMAL } }],
    ['een andere header dan de CSP', { '/sw.js': { 'X-Frame-Options': 'SAMEORIGIN' } }],
    ['een extra header naast de CSP', { '/sw.js': { 'Content-Security-Policy': SMAL, 'Referrer-Policy': 'origin' } }],
    ['een leeg blok voor een pad', { '/sw.js': {} }],
    ['een regeleinde in de waarde', { '/sw.js': { 'Content-Security-Policy': `${SMAL}\nSet-Cookie: a=b` } }],
    ['een externe bron', { '/sw.js': { 'Content-Security-Policy': "default-src 'none'; connect-src 'self' https://elders.example" } }],
    ["'unsafe-eval'", { '/sw.js': { 'Content-Security-Policy': "default-src 'none'; connect-src 'self'; script-src 'unsafe-eval'" } }],
    ['een wildcard', { '/sw.js': { 'Content-Security-Policy': "default-src 'none'; connect-src *" } }],
    ['geen connect-src', { '/sw.js': { 'Content-Security-Policy': "default-src 'none'" } }],
    ['geen default-src', { '/sw.js': { 'Content-Security-Policy': "connect-src 'self'" } }],
    ['een lijst in plaats van een object', []],
  ])('weigert %s', (_naam, paden) => {
    expect(() => valideerSecurityHeaders(metPaden(paden))).toThrow(ConfigFout)
  })

  it('headersVoorPad: de gewone headers, met de CSP van het pad als die er is', () => {
    const config = valideerSecurityHeaders(metPaden({ '/sw.js': { 'Content-Security-Policy': SMAL } }))
    expect(headersVoorPad(config, '/sw.js')).toEqual({ ...GELDIG.headers, 'Content-Security-Policy': SMAL })
    expect(headersVoorPad(config, '/')).toEqual(GELDIG.headers)
    // Exact pad: geen prefix, en de querystring telt niet.
    expect(headersVoorPad(config, '/sw.js.map')).toEqual(GELDIG.headers)
    expect(headersVoorPad(config, '/sw.js?v=2')['Content-Security-Policy']).toBe(SMAL)
    expect(headersVoorPad(config, '/gezinsplan/sw.js')).toEqual(GELDIG.headers)
  })

  // #108, review: de Edge Rules triggeren op exacte URL's per hostnaam, dus de lijst hostnamen is
  // onbetrouwbare invoer die letterlijk in Bunny belandt. Een wildcard of een poort zou van de
  // exacte URL opnieuw een patroon maken.
  describe('hostnamen', () => {
    const SW = { '/sw.js': { 'Content-Security-Policy': SMAL } }

    it('aanvaardt een lijst hostnamen en geeft per hostnaam de exacte URL van het pad', () => {
      const config = valideerSecurityHeaders({ ...GELDIG, paden: SW, hostnamen: ['app.binnenzak.example', 'zone.b-cdn.example'] })
      expect(config.hostnamen).toEqual(['app.binnenzak.example', 'zone.b-cdn.example'])
      expect(edgeRuleUrls(config, '/sw.js')).toEqual(['https://app.binnenzak.example/sw.js', 'https://zone.b-cdn.example/sw.js'])
    })

    it('zonder paden mag hostnamen ontbreken (de site heeft geen headers per pad)', () => {
      expect(valideerSecurityHeaders(GELDIG).hostnamen).toEqual([])
    })

    it('edgeRuleUrls weigert een pad zonder eigen headers', () => {
      const config = valideerSecurityHeaders({ ...GELDIG, paden: SW, hostnamen: ['app.binnenzak.example'] })
      expect(() => edgeRuleUrls(config, '/')).toThrow(ConfigFout)
      expect(() => edgeRuleUrls(config, '/sw.js?x=1')).toThrow(ConfigFout)
    })

    it.each([
      ['paden zonder hostnamen', { ...GELDIG, paden: SW }],
      ['een lege lijst', { ...GELDIG, paden: SW, hostnamen: [] }],
      ['een object in plaats van een lijst', { ...GELDIG, paden: SW, hostnamen: { a: 'app.binnenzak.example' } }],
      ['een wildcard', { ...GELDIG, paden: SW, hostnamen: ['*.binnenzak.example'] }],
      ['een ster alleen', { ...GELDIG, paden: SW, hostnamen: ['*'] }],
      ['een poort', { ...GELDIG, paden: SW, hostnamen: ['app.binnenzak.example:443'] }],
      ['een schema', { ...GELDIG, paden: SW, hostnamen: ['https://app.binnenzak.example'] }],
      ['een pad', { ...GELDIG, paden: SW, hostnamen: ['app.binnenzak.example/sw.js'] }],
      ['hoofdletters', { ...GELDIG, paden: SW, hostnamen: ['App.binnenzak.example'] }],
      ['één label', { ...GELDIG, paden: SW, hostnamen: ['localhost'] }],
      ['een lege string', { ...GELDIG, paden: SW, hostnamen: [''] }],
      ['een getal', { ...GELDIG, paden: SW, hostnamen: [1] }],
      ['een regeleinde', { ...GELDIG, paden: SW, hostnamen: ['app.binnenzak.example\nx.example'] }],
      ['een dubbele hostnaam', { ...GELDIG, paden: SW, hostnamen: ['app.binnenzak.example', 'app.binnenzak.example'] }],
    ])('weigert %s', (_naam, json) => {
      expect(() => valideerSecurityHeaders(json)).toThrow(ConfigFout)
    })

    it('het echte bestand noemt precies de twee hostnamen van de Pull Zone', () => {
      const config = laadSecurityHeaders()
      expect(config.hostnamen).toEqual(['app.binnenzak.be', 'binnenzak.b-cdn.net'])
      expect(edgeRuleUrls(config, '/sw.js')).toEqual(['https://app.binnenzak.be/sw.js', 'https://binnenzak.b-cdn.net/sw.js'])
    })
  })

  it('het echte bestand geeft /sw.js de smalle CSP uit ADR-0017, en de pagina\'s de gewone', () => {
    const config = laadSecurityHeaders()
    expect(headersVoorPad(config, '/sw.js')['Content-Security-Policy']).toBe(SMAL)
    expect(headersVoorPad(config, '/gezinsplan/')['Content-Security-Policy']).toBe(config.headers['Content-Security-Policy'])
    expect(Object.keys(config.paden)).toEqual(['/sw.js'])
  })

  describe('controleerLive met paden', () => {
    const config = valideerSecurityHeaders(metPaden({ '/sw.js': { 'Content-Security-Policy': SMAL } }))
    const antwoord = (pad, extra = (h) => h) => {
      const h = new Headers({ ...headersVoorPad(config, pad), 'Cache-Control': cacheControlVoor(pad, config.cache) })
      return new Response('', { status: 200, headers: extra(h) })
    }

    it('groen: /sw.js met de smalle CSP, / met de gewone', async () => {
      const fetchStub = async (url) => antwoord(new URL(url).pathname)
      expect(await controleerLive('https://app.binnenzak.example', { config, paden: ['/', '/sw.js'], fetch: fetchStub })).toEqual([])
    })

    it('rood: /sw.js met de gewone CSP (de Edge Rule voor /sw.js ontbreekt)', async () => {
      const fetchStub = async (url) => antwoord(new URL(url).pathname === '/sw.js' ? '/' : '/')
      const fouten = await controleerLive('https://app.binnenzak.example', { config, paden: ['/sw.js'], fetch: fetchStub })
      expect(fouten.join('\n')).toMatch(/\/sw\.js Content-Security-Policy: wijkt af/)
    })

    // Bootst de Edge Rules van Bunny na: regel 8 geeft de smalle CSP als de trigger de volledige URL
    // (met querystring) raakt; regel 1 geeft anders de gewone. Zo toont de test het verschil tussen
    // een patroon (*/sw.js) en de exacte URL's uit bunny.md §2.
    const bunny = (regel8) => async (url) => {
      const pad = new URL(url).pathname + new URL(url).search
      const csp = regel8(url) ? SMAL : GELDIG.headers['Content-Security-Policy']
      return new Response('', { status: 200, headers: { ...GELDIG.headers, 'Content-Security-Policy': csp, 'Cache-Control': cacheControlVoor(pad, config.cache) } })
    }
    const LOKPADEN = ['/?x=/sw.js', '/gezinsplan/?x=/sw.js']

    it('groen: regel 8 met exacte URL\'s geeft /?x=/sw.js en /gezinsplan/?x=/sw.js de gewone CSP', async () => {
      const exact = (url) => edgeRuleUrls(config, '/sw.js').includes(url)
      expect(await controleerLive('https://app.binnenzak.example', { config, paden: ['/sw.js', ...LOKPADEN], fetch: bunny(exact) })).toEqual([])
    })

    it.each(LOKPADEN)('rood: regel 8 met het patroon */sw.js geeft %s de smalle CSP, met een eigen melding', async (lokpad) => {
      const patroon = (url) => url.endsWith('/sw.js')
      const fouten = await controleerLive('https://app.binnenzak.example', { config, paden: ['/sw.js', lokpad], fetch: bunny(patroon) })
      const tekst = fouten.join('\n')
      expect(tekst).toContain(`${lokpad} Content-Security-Policy: wijkt af`)
      expect(tekst).toContain(`${lokpad} Content-Security-Policy: kreeg de CSP van /sw.js; de trigger van die Edge Rule is niet exact`)
      // /sw.js zelf is wel juist: de fout zit alleen in het te brede patroon.
      expect(fouten.some((f) => f.startsWith('/sw.js '))).toBe(false)
    })

    it('geen eigen melding als een pagina een andere, foute CSP krijgt (alleen "wijkt af")', async () => {
      const fetchStub = async () => new Response('', { status: 200, headers: { ...GELDIG.headers, 'Content-Security-Policy': "default-src 'none'" } })
      const fouten = await controleerLive('https://app.binnenzak.example', { config, paden: ['/?x=/sw.js'], fetch: fetchStub })
      expect(fouten.join('\n')).toMatch(/wijkt af/)
      expect(fouten.join('\n')).not.toMatch(/kreeg de CSP van/)
    })

    it.each(['//elders.example/', '/\\elders.example/'])('weigert een pad dat naar een andere host wijst (%s)', async (pad) => {
      const fetchStub = async () => {
        throw new Error('mag niet opgehaald worden')
      }
      await expect(controleerLive('https://app.binnenzak.example', { config, paden: [pad], fetch: fetchStub })).rejects.toThrow(ConfigFout)
    })

    it('rood: /sw.js met twee CSP-headers (regel 1 geldt er ook), met een eigen melding', async () => {
      const fetchStub = async (url) =>
        antwoord(new URL(url).pathname, (h) => {
          h.append('Content-Security-Policy', GELDIG.headers['Content-Security-Policy'])
          return h
        })
      const fouten = await controleerLive('https://app.binnenzak.example', { config, paden: ['/sw.js'], fetch: fetchStub })
      expect(fouten.join('\n')).toMatch(/\/sw\.js Content-Security-Policy: staat er meer dan één keer/)
    })
  })
})

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// C2 (shell.md §9.5): elke index.html in dist/ moet de meta-CSP hebben, niet alleen de root.
describe('--build op een map (#108, C2)', () => {
  const policy = laadSecurityHeaders().headers['Content-Security-Policy']
  const goed = `<!doctype html><html><head><meta charset="UTF-8" /><meta http-equiv="Content-Security-Policy" content="${metaCsp(policy).replaceAll("'", '&#39;')}" /><script type="module" src="/a.js"></script></head></html>`
  const fout = '<!doctype html><html><head><meta charset="UTF-8" /><script type="module" src="/a.js"></script></head></html>'

  function maakDist(bestanden) {
    const dir = mkdtempSync(join(tmpdir(), 'binnenzak-build-'))
    for (const [pad, inhoud] of Object.entries(bestanden)) {
      mkdirSync(dirname(join(dir, pad)), { recursive: true })
      writeFileSync(join(dir, pad), inhoud)
    }
    return dir
  }
  const draai = (dir) => {
    try {
      const stdout = execFileSync(process.execPath, [join(ROOT, 'scripts', 'security-headers.mjs'), '--build', dir], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      return { status: 0, uit: stdout }
    } catch (e) {
      return { status: e.status, uit: String(e.stderr) }
    }
  }

  it('indexBestanden vindt elke index.html, gesorteerd', () => {
    const dir = maakDist({ 'index.html': goed, 'gezinsplan/index.html': goed, 'gezinsplan/assets/a.js': '' })
    try {
      expect(indexBestanden(dir).map((p) => p.slice(dir.length + 1).split(sep).join('/'))).toEqual(['gezinsplan/index.html', 'index.html'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('groen als elke index.html de meta-CSP heeft', () => {
    const dir = maakDist({ 'index.html': goed, 'gezinsplan/index.html': goed })
    try {
      const r = draai(dir)
      expect(r.status).toBe(0)
      expect(r.uit).toMatch(/2 index\.html/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rood als één index.html (die van een app) de meta-CSP mist, met het pad in de melding', () => {
    const dir = maakDist({ 'index.html': goed, 'gezinsplan/index.html': fout })
    try {
      const r = draai(dir)
      expect(r.status).toBe(1)
      expect(r.uit).toMatch(/gezinsplan\/index\.html/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('configuratiefout als de map geen enkele index.html bevat (een lege scan bewijst niets)', () => {
    const dir = maakDist({ 'assets/a.js': '' })
    try {
      expect(draai(dir).status).toBe(2)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
