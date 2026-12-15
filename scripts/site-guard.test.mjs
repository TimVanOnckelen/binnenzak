// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  REFERENTIE_CSP,
  controleerBestand,
  controleerHeaders,
  formatteer,
  run,
  samenvatting,
} from './site-guard.mjs'

// Bewaakt spec website §8 (#110, ADR-0014 punt 3, ADR-0001): de publieke site laadt niets van
// buiten, heeft geen JavaScript, geen formulieren, geen opslag en geen analytics, en het
// headersbestand is niet ruimer dan ADR-0014. Elke negatieve fixture heeft het patroon op een
// vaste regel, zodat de test ook het regelnummer in de melding controleert.

const HIER = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HIER, '..')
const FIXTURES = join(HIER, 'fixtures', 'site-guard')
const lees = (...p) => readFileSync(join(FIXTURES, ...p), 'utf8')

/** Controleert een fixture als bronbestand; pagina = een HTML-bestand dat geen fragment is. */
function check(rel, opties = {}) {
  const pad = `apps/site/${rel.split('/').pop()}`
  return controleerBestand(pad, lees(rel), { pagina: rel.endsWith('.html'), ...opties }).map((o) => `${o.regel} ${o.code}`)
}

// T1 tot T5: [fixture, code, regel]. HTML: regel 10; CSS: regel 3; SVG: regel 3; tekst: regel 3.
const NEGATIEF = [
  ['fout/S1-img-absoluut.html', 'S1', 10],
  ['fout/S1-img-protocol-relatief.html', 'S1', 10],
  ['fout/S1-img-backslash.html', 'S1', 10],
  ['fout/S1-link-stylesheet.html', 'S1', 10],
  ['fout/S1-srcset-tweede-kandidaat.html', 'S1', 10],
  ['fout/S1-svg-image.html', 'S1', 10],
  ['fout/S1-video-poster.html', 'S1', 10],
  ['fout/S1-a-http.html', 'S1', 10],
  ['fout/S1-a-protocol-relatief.html', 'S1', 10],
  ['fout/S1-mailto-ander-domein.html', 'S1', 10],
  ['fout/S1-svg-use-extern.svg', 'S1', 3],
  ['fout/S2-import-google.css', 'S2', 3],
  ['fout/S2-import-string.css', 'S2', 3],
  ['fout/S2-url-protocol-relatief.css', 'S2', 3],
  ['fout/S2-font-face-extern.css', 'S2', 3],
  ['fout/S2-image-set.css', 'S2', 3],
  ['fout/S3-form.html', 'S3', 10],
  ['fout/S3-input.html', 'S3', 10],
  ['fout/S3-textarea.html', 'S3', 10],
  ['fout/S3-select.html', 'S3', 10],
  ['fout/S3-formaction.html', 'S3', 10],
  ['fout/S4-iframe.html', 'S4', 10],
  ['fout/S4-frame.html', 'S4', 10],
  ['fout/S4-embed.html', 'S4', 10],
  ['fout/S4-object.html', 'S4', 10],
  ['fout/S4-portal.html', 'S4', 10],
  ['fout/S5-script-inline.html', 'S5', 10],
  ['fout/S5-script-src.html', 'S5', 10],
  ['fout/S5-script-module.html', 'S5', 10],
  ['fout/S5-importmap.html', 'S5', 10],
  ['fout/S5-script-in-template.html', 'S5', 10],
  ['fout/S5-svg-script.svg', 'S5', 3],
  ['fout/S6-onclick.html', 'S6', 10],
  ['fout/S6-javascript-url.html', 'S6', 10],
  ['fout/S6-javascript-url-verstopt.html', 'S6', 10],
  ['fout/S6-svg-onload.svg', 'S6', 3],
  ['fout/S7-preconnect.html', 'S7', 10],
  ['fout/S7-dns-prefetch.html', 'S7', 10],
  ['fout/S7-modulepreload.html', 'S7', 10],
  ['fout/S7-manifest.html', 'S7', 10],
  ['fout/S8-style-attribuut.html', 'S8', 10],
  ['fout/S8-style-blok.html', 'S8', 10],
  ['fout/S8-svg-style.html', 'S8', 10],
  ['fout/S8-svg-style-attribuut.svg', 'S8', 3],
  ['fout/S9-tracker-in-attribuut.html', 'S9', 10],
  ['fout/S9-ping.html', 'S9', 10],
  ['fout/S9-data-attribuut.html', 'S9', 10],
  ['fout/S9-css-tracker.css', 'S9', 3],
  ['fout/S10-localstorage-attribuut.html', 'S10', 10],
  ['fout/S10-cookie-attribuut.html', 'S10', 10],
  ['fout/S10-css-opslag.css', 'S10', 3],
  ['fout/S10-tekstbestand.txt', 'S10', 3],
  ['fout/S11-base.html', 'S11', 10],
  ['fout/S11-meta-refresh.html', 'S11', 10],
  ['fout/S11-meta-set-cookie.html', 'S11', 10],
  ['fout/S11-meta-csp.html', 'S11', 10],
  ['fout/S12-data-font.css', 'S12', 3],
  ['fout/S12-data-octet.css', 'S12', 3],
  ['fout/S13/prijzen.html', 'S13', 10],
  ['fout/S13-eur/prijzen.html', 'S13', 10],
  ['fout/S13-entiteit/prijzen.html', 'S13', 10],
  ['fout/S14-geen-lang.html', 'S14', 2],
  ['fout/S14-geen-sprong.html', 'S14', 8],
  ['fout/S14-twee-h1.html', 'S14', 11],
  ['fout/S14-geen-h1.html', 'S14', 7],
]

describe('site-guard: negatieve fixtures (T1 tot T5)', () => {
  it.each(NEGATIEF)('%s faalt met %s op regel %i', (rel, code, regel) => {
    expect(check(rel)).toEqual([`${regel} ${code}`])
  })

  it('elke code S1 tot S14 heeft minstens één negatieve fixture', () => {
    const codes = new Set(NEGATIEF.map(([, code]) => code))
    for (let i = 1; i <= 14; i++) expect(codes, `S${i}`).toContain(`S${i}`)
  })

  it('elke fixture in fout/ staat in de tabel (geen vergeten fixture)', () => {
    const inTabel = new Set(NEGATIEF.map(([rel]) => rel))
    const opSchijf = readdirSync(join(FIXTURES, 'fout'), { recursive: true })
      .map((p) => `fout/${String(p).split('\\').join('/')}`)
      .filter((p) => /\.(html|css|svg|txt)$/.test(p) && !p.includes('T6-'))
    for (const p of opSchijf) expect(inTabel, p).toContain(p)
  })
})

describe('site-guard: positieve fixtures', () => {
  it.each([['goed/pagina.html'], ['goed/stijl.css'], ['goed/icoon.svg'], ['goed/S13/prijzen.html']])('%s slaagt', (rel) => {
    expect(check(rel)).toEqual([])
  })

  it('T4: "Wij gebruiken geen Google Analytics" in gewone tekst mag', () => {
    expect(lees('goed/pagina.html')).toContain('geen Google Analytics')
  })

  it('T5: het woord "cookies" en "localStorage" in een <p> mag, in een attribuut niet', () => {
    expect(lees('goed/pagina.html')).toMatch(/<p>[^<]*cookies[^<]*localStorage/)
  })

  it('S13: met BEDRAGEN_TOEGELATEN aan mag een bedrag in prijzen.html', () => {
    expect(check('fout/S13/prijzen.html', { bedragenToegelaten: true })).toEqual([])
  })

  it('S14 geldt alleen voor pagina’s, niet voor de gedeelde fragmenten', () => {
    const fragment = '<header><nav aria-label="Hoofdmenu"><a href="/">Start</a></nav></header>\n'
    expect(controleerBestand('apps/site/delen/kop.html', fragment, { pagina: false })).toEqual([])
  })
})

describe('site-guard: build (S6 bestandsnaam, S9 bestandsnaam)', () => {
  it.each([
    ['apps/site/dist/assets/a-123.js', 'S6'],
    ['apps/site/dist/assets/a.mjs', 'S6'],
    ['apps/site/dist/a.cjs', 'S6'],
    ['apps/site/dist/assets/gtag.gif', 'S9'],
  ])('%s geeft %s', (pad, code) => {
    expect(controleerBestand(pad, null, { pagina: false }).map((o) => o.code)).toContain(code)
  })
})

describe('site-guard: foutmeldingen zonder inhoud (T6)', () => {
  it('toont alleen pad:regel  code, nooit de naam, het mailadres of de host', () => {
    const overtredingen = controleerBestand('apps/site/x.html', lees('fout/T6-geen-inhoud.html'), { pagina: true })
    expect(overtredingen.map((o) => o.code).sort()).toEqual(['S1', 'S1'])
    const uitvoer = [...formatteer(overtredingen), samenvatting(overtredingen, 1)].join('\n')
    expect(uitvoer).toMatch(/^apps\/site\/x\.html:10 {2}S1$/m)
    for (const verboden of ['jan', 'peeters', 'Jan', '@', 'voorbeeld', 'geheim-host', 'example.org', 'mailto']) {
      expect(uitvoer).not.toContain(verboden)
    }
  })
})

// --- run(): bron, build en headers in een tijdelijke repo ---------------------------------------

const PAGINA = lees('goed/pagina.html')
const ECHTE_HEADERS = readFileSync(join(ROOT, 'hosting', 'site-security-headers.json'), 'utf8')
const APP_HEADERS = readFileSync(join(ROOT, 'hosting', 'security-headers.json'), 'utf8')

let tijdelijk = []
afterEach(() => {
  for (const d of tijdelijk) rmSync(d, { recursive: true, force: true })
  tijdelijk = []
})

function maakRepo({ dist = true, siteHeaders = ECHTE_HEADERS, extra = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'site-guard-'))
  tijdelijk.push(root)
  const schrijf = (rel, inhoud) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), inhoud)
  }
  schrijf('apps/site/index.html', PAGINA)
  schrijf('apps/site/delen/kop.html', '<header><a href="/">Start</a></header>\n')
  schrijf('apps/site/src/site.css', 'body { margin: 0; }\n')
  if (dist) {
    schrijf('apps/site/dist/index.html', PAGINA)
    schrijf('apps/site/dist/assets/site-abc.css', 'body{margin:0}\n')
  }
  schrijf('hosting/site-security-headers.json', siteHeaders)
  schrijf('hosting/security-headers.json', APP_HEADERS)
  for (const [rel, inhoud] of Object.entries(extra)) schrijf(rel, inhoud)
  return root
}

function draai(root, opties = {}) {
  const log = []
  const fout = []
  const code = run({ root, log: (s) => log.push(s), fout: (s) => fout.push(s), ...opties })
  return { code, log: log.join('\n'), fout: fout.join('\n') }
}

describe('site-guard: run en exitcodes (T7)', () => {
  it('exit 0 op een correcte site', () => {
    const r = draai(maakRepo())
    expect(r.fout).toBe('')
    expect(r.code).toBe(0)
  })

  it('exit 1 met pad:regel  code als de build een .js-bestand bevat', () => {
    const r = draai(maakRepo({ extra: { 'apps/site/dist/assets/a.js': 'console.log(1)\n' } }))
    expect(r.code).toBe(1)
    expect(r.fout).toMatch(/^apps\/site\/dist\/assets\/a\.js:1 {2}S6$/m)
    expect(r.fout).toMatch(/S6: 1/)
  })

  it('S15: een pagina uit de bron die in de build ontbreekt', () => {
    const r = draai(maakRepo({ extra: { 'apps/site/privacy.html': PAGINA } }))
    expect(r.code).toBe(1)
    expect(r.fout).toMatch(/^apps\/site\/dist\/privacy\.html:1 {2}S15$/m)
  })

  it('exit 2 als de build ontbreekt', () => {
    const r = draai(maakRepo({ dist: false }))
    expect(r.code).toBe(2)
    expect(r.fout).toMatch(/configuratiefout/)
  })

  it('exit 2 als de build leeg is', () => {
    const root = maakRepo({ dist: false })
    mkdirSync(join(root, 'apps/site/dist'), { recursive: true })
    expect(draai(root).code).toBe(2)
  })

  it('exit 2 als er geen bronbestanden zijn', () => {
    const root = maakRepo()
    rmSync(join(root, 'apps/site/index.html'))
    rmSync(join(root, 'apps/site/delen'), { recursive: true })
    rmSync(join(root, 'apps/site/src'), { recursive: true })
    expect(draai(root).code).toBe(2)
  })

  it('exit 2 bij ongeldige JSON in het headersbestand', () => {
    const r = draai(maakRepo({ siteHeaders: '{ niet geldig' }))
    expect(r.code).toBe(2)
    expect(r.fout).toMatch(/configuratiefout/)
  })

  it('exit 2 bij een onverwachte fout, zonder stacktrace', () => {
    const r = draai(maakRepo(), {
      leesBestand: () => {
        throw new TypeError('geheim pad /home/jan')
      },
    })
    expect(r.code).toBe(2)
    expect(r.fout).toBe('site-guard: onverwachte fout (TypeError)')
  })

  it('zonder build alleen bron en headers met --zonder-build (vóór de build)', () => {
    const r = draai(maakRepo({ dist: false }), { onderdelen: ['bron', 'headers'] })
    expect(r.code).toBe(0)
  })
})

// --- Headers (T8, T9) -----------------------------------------------------------------------

const PAD = 'hosting/site-security-headers.json'
const app = JSON.parse(APP_HEADERS)
function headersMet(wijzig) {
  const json = JSON.parse(ECHTE_HEADERS)
  wijzig(json.headers)
  return JSON.stringify(json, null, 2)
}
const metCsp = (csp) => headersMet((h) => (h['Content-Security-Policy'] = csp))
const codes = (tekst) => controleerHeaders(PAD, tekst, app).map((o) => o.code)

describe('site-guard: headersbestand niet ruimer dan ADR-0014 (T8)', () => {
  it('het echte bestand slaagt', () => {
    expect(codes(ECHTE_HEADERS)).toEqual([])
  })

  it("de referentie-CSP van ADR-0014 zelf (script-src 'self') slaagt ook", () => {
    expect(codes(metCsp(REFERENTIE_CSP))).toEqual([])
  })

  it.each([
    ['script-src met een host', REFERENTIE_CSP.replace("script-src 'self'", "script-src 'self' https://x.example.org"), 'H2'],
    ["'unsafe-inline' in style-src", REFERENTIE_CSP.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'"), 'H2'],
    ["'unsafe-eval' in script-src", REFERENTIE_CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'"), 'H2'],
    ['* in img-src', REFERENTIE_CSP.replace("img-src 'self' data:", "img-src 'self' data: *"), 'H2'],
    ['https: in font-src', REFERENTIE_CSP.replace("font-src 'self'", "font-src 'self' https:"), 'H2'],
    ["connect-src 'self'", REFERENTIE_CSP.replace("connect-src 'none'", "connect-src 'self'"), 'H2'],
    ['een nonce', REFERENTIE_CSP.replace("script-src 'self'", "script-src 'self' 'nonce-abc'"), 'H2'],
    ['frame-ancestors ontbreekt', REFERENTIE_CSP.replace("frame-ancestors 'none'; ", ''), 'H1'],
    ['default-src ontbreekt', REFERENTIE_CSP.replace("default-src 'none'; ", ''), 'H1'],
    ['een extra frame-src met een host', `${REFERENTIE_CSP}; frame-src https://x.example.org`, 'H2'],
    ["een extra worker-src 'self'", `${REFERENTIE_CSP}; worker-src 'self'`, 'H2'],
    ['report-uri', `${REFERENTIE_CSP}; report-uri /r`, 'H3'],
    ['report-to', `${REFERENTIE_CSP}; report-to standaard`, 'H3'],
  ])('CSP met %s faalt met %s', (_naam, csp, code) => {
    expect(codes(metCsp(csp))).toEqual([code])
  })

  it.each([
    ['Set-Cookie', 'a=b', 'H4'],
    ['Access-Control-Allow-Origin', '*', 'H4'],
    ['Clear-Site-Data', '"cache"', 'H4'],
    ['Content-Security-Policy-Report-Only', "default-src 'none'", 'H4'],
    ['Link', '<https://x.example.org/>; rel=preconnect', 'H4'],
    ['Reporting-Endpoints', 'a="https://x.example.org/r"', 'H3'],
    ['X-Onbekend', 'iets', 'H4'],
  ])('een extra header %s faalt met %s', (naam, waarde, code) => {
    expect(codes(headersMet((h) => (h[naam] = waarde)))).toEqual([code])
  })

  it.each([
    ['een afwijkende Referrer-Policy', (h) => (h['Referrer-Policy'] = 'strict-origin')],
    ['een ontbrekende X-Frame-Options', (h) => delete h['X-Frame-Options']],
    ['HSTS korter dan bij de app', (h) => (h['Strict-Transport-Security'] = 'max-age=60')],
  ])('%s faalt met H5', (_naam, wijzig) => {
    expect(codes(headersMet(wijzig))).toEqual(['H5'])
  })

  it('een ontbrekende CSP faalt met H1', () => {
    expect(codes(headersMet((h) => delete h['Content-Security-Policy']))).toEqual(['H1'])
  })

  it('meldt het regelnummer van de CSP in het bestand', () => {
    const tekst = metCsp(`${REFERENTIE_CSP}; report-uri /r`)
    const regel = tekst.split('\n').findIndex((r) => r.includes('"Content-Security-Policy"')) + 1
    expect(controleerHeaders(PAD, tekst, app)).toEqual([{ pad: PAD, regel, code: 'H3' }])
  })
})

describe('site-guard: referentie-CSP (T9)', () => {
  it('staat letterlijk in ADR-0014', () => {
    const adrMap = join(ROOT, 'docs', 'adr')
    const naam = readdirSync(adrMap).find((n) => n.startsWith('0014-'))
    expect(naam).toBeDefined()
    expect(readFileSync(join(adrMap, naam), 'utf8')).toContain(REFERENTIE_CSP)
  })
})

describe('site-guard: de echte site (CI is groen op de echte bron)', () => {
  it('de bron en het headersbestand van de repo geven geen overtredingen', () => {
    const r = draai(ROOT, { onderdelen: ['bron', 'headers'] })
    expect(r.fout).toBe('')
    expect(r.code).toBe(0)
  })
})
