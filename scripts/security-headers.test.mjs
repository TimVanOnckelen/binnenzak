// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  ConfigFout,
  HEADERS_PAD,
  cacheControlVoor,
  controleerLive,
  controleerMetaCsp,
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
  const stub = (status, extra = {}) => async () => new Response('', { status, headers: extra })

  it('groen: een 404 zonder verboden headers, ook zonder de verwachte headers', async () => {
    expect(await controleerLive(BASIS, { config, paden: [], foutPaden: ['/bestaat-niet'], fetch: stub(404, { Server: 'BunnyCDN-DE1' }), streng: true })).toEqual([])
  })

  it.each([
    ['NEL', '{"report_to":"x","max_age":1}'],
    ['Report-To', '{"group":"x","endpoints":[{"url":"https://r.example.org"}]}'],
    ['Reporting-Endpoints', 'x="https://r.example.org"'],
    ['Content-Security-Policy-Report-Only', "default-src 'none'; report-uri https://r.example.org"],
    ['Set-Cookie', '__bunny=abc; Path=/'],
  ])('rood: %s op het 404-antwoord, met pad en naam maar zonder waarde', async (naam, waarde) => {
    const fouten = await controleerLive(BASIS, { config, paden: [], foutPaden: ['/bestaat-niet'], fetch: stub(404, { [naam]: waarde }), streng: true })
    expect(fouten.some((f) => f.startsWith(`/bestaat-niet ${naam.toLowerCase()}: verboden`))).toBe(true)
    expect(fouten.join('\n')).not.toContain(waarde)
    expect(fouten.join('\n')).not.toMatch(/example\.org/)
  })

  it('rood: een foutpad dat 200 geeft (dan controleren we het 404-antwoord niet echt)', async () => {
    const fouten = await controleerLive(BASIS, { config, paden: [], foutPaden: ['/bestaat-niet'], fetch: stub(200), streng: true })
    expect(fouten.join('\n')).toMatch(/\/bestaat-niet gaf status 200, verwacht 404/)
  })

  it('rood: een foutpad dat doorverwijst (een redirect verbergt het 404-antwoord)', async () => {
    const fouten = await controleerLive(BASIS, { config, paden: [], foutPaden: ['/bestaat-niet'], fetch: stub(302, { Location: 'https://elders.example/' }), streng: true })
    expect(fouten.join('\n')).toMatch(/302/)
    expect(fouten.join('\n')).not.toContain('elders.example')
  })

  it('weigert foutPaden zonder streng: zonder denylist zou het foutpad niets controleren', async () => {
    await expect(controleerLive(BASIS, { config, paden: [], foutPaden: ['/x'], fetch: stub(404) })).rejects.toThrow(ConfigFout)
  })

  it('weigert een foutpad dat niet met / begint', async () => {
    await expect(controleerLive(BASIS, { config, paden: [], foutPaden: ['x'], fetch: stub(404), streng: true })).rejects.toThrow(ConfigFout)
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
    expect(a).toEqual({ modus: 'controleer', basis: 'https://x.example', paden: ['/a.svg'], configPad: HEADERS_PAD, bron: 'hosting/security-headers.json', streng: false, foutPaden: [] })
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

  it('--fout-pad verzamelt paden voor een echt 404-antwoord', () => {
    const a = leesArgumenten(['--streng', '--controleer', 'https://x.example', '--fout-pad', '/a', '--fout-pad', '/b'], ROOT)
    expect(a.modus === 'controleer' && a.foutPaden).toEqual(['/a', '/b'])
  })

  it.each([
    ['--fout-pad zonder --streng (zonder denylist controleert het niets)', ['--controleer', 'https://x.example', '--fout-pad', '/x']],
    ['--fout-pad zonder waarde', ['--streng', '--controleer', 'https://x.example', '--fout-pad']],
    ['--fout-pad met --build', ['--build', 'dist/index.html', '--fout-pad', '/x']],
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
