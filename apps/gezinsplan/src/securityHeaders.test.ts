import { describe, expect, it } from 'vitest'
import headersRaw from '../../../hosting/security-headers.json?raw'
import allowlistRaw from '../../../scripts/privacy-allowlist.json?raw'
import bunnyMd from '../../../docs/hosting/bunny.md?raw'
import indexHtml from '../index.html?raw'
import { edgeRuleUrls, metaCsp, parseCsp, valideerSecurityHeaders } from '../../../scripts/security-headers.mjs'

// Bewaakt #2, ADR-0001 en architectuur §8.1: de CSP is de garantie in de browser dat er geen
// inhoud naar een niet-toegelaten adres vertrekt, ook niet bij een bug of een gecompromitteerde
// dependency. Een versoepeling moet een bewuste, zichtbare keuze zijn: deze test faalt dan.

const config = valideerSecurityHeaders(JSON.parse(headersRaw))
const { headers, cache, paden, hostnamen } = config
const policy = headers['Content-Security-Policy']
const csp = parseCsp(policy)
const allowlist = JSON.parse(allowlistRaw) as { domeinen: { domein: string; soort: 'verbinding' | 'tekst' }[] }

const bronnen = (directive: string) => [...(csp.get(directive) ?? [])].sort()

describe('Content-Security-Policy (hosting/security-headers.json)', () => {
  it.each([
    ['default-src', ["'self'"]],
    ['script-src', ["'self'"]],
    ['style-src', ["'self'"]],
    ['font-src', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'none'"]],
  ])('%s is exact %j', (directive, verwacht) => {
    expect(bronnen(directive)).toEqual([...verwacht].sort())
  })

  it("img-src laat alleen 'self', data: en blob: toe (ingebedde afbeeldingen en export)", () => {
    expect(bronnen('img-src')).toEqual(["'self'", 'blob:', 'data:'])
  })

  it.each(["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", "'wasm-unsafe-eval'", "'strict-dynamic'", '*', 'http:', 'https:', 'ws:', 'wss:'])(
    'bevat nergens %s',
    (verboden) => {
      for (const [directive, lijst] of csp) expect(lijst, directive).not.toContain(verboden)
    },
  )

  it('heeft geen http://-bron en geen wildcard-host', () => {
    expect(policy).not.toMatch(/http:\/\//)
    expect(policy).not.toMatch(/\*\./)
  })

  it("connect-src bevat geen 'self': ook onze eigen host hoort geen inhoud te krijgen (ADR-0001)", () => {
    expect(bronnen('connect-src')).not.toContain("'self'")
  })

  it('elke host in connect-src staat in de allowlist als verbinding', () => {
    const verbindingen = allowlist.domeinen.filter((d) => d.soort === 'verbinding').map((d) => d.domein)
    const hosts = bronnen('connect-src').map((b) => new URL(b).hostname)
    expect(hosts.length).toBeGreaterThan(0)
    for (const b of bronnen('connect-src')) expect(new URL(b).protocol).toBe('https:')
    for (const h of hosts) expect(verbindingen, h).toContain(h)
  })

  it('geen enkel domein van soort tekst staat in de CSP', () => {
    for (const d of allowlist.domeinen.filter((x) => x.soort === 'tekst')) expect(policy).not.toContain(d.domein)
  })
})

describe('Overige security-headers', () => {
  it('HSTS geldt minstens 180 dagen, zonder includeSubDomains of preload (omkeerbaar)', () => {
    const hsts = headers['Strict-Transport-Security']
    const maxAge = Number(/max-age=(\d+)/.exec(hsts)?.[1])
    expect(maxAge).toBeGreaterThanOrEqual(15552000)
    expect(hsts).not.toMatch(/includeSubDomains|preload/i)
  })

  it.each([
    ['X-Content-Type-Options', 'nosniff'],
    ['X-Frame-Options', 'DENY'],
    ['Referrer-Policy', 'no-referrer'],
    ['Cross-Origin-Opener-Policy', 'same-origin'],
  ])('%s is %s', (naam, waarde) => {
    expect(headers[naam]).toBe(waarde)
  })

  it('Permissions-Policy zet camera, microfoon en locatie uit', () => {
    for (const f of ['camera=()', 'microphone=()', 'geolocation=()']) expect(headers['Permissions-Policy']).toContain(f)
  })
})

describe('Meta-CSP in de build (tweede laag, vite.config.ts)', () => {
  // Ontbreekt de Edge Rule met de CSP, dan is dit de enige policy. Ze moet dus even streng zijn
  // als de header, op frame-ancestors na (werkt niet in een meta-tag; X-Frame-Options en de
  // header dekken dat).
  const meta = parseCsp(metaCsp(policy))

  it('bevat elke directive van de header met dezelfde bronnen, behalve frame-ancestors', () => {
    const verwacht = [...csp.keys()].filter((d) => d !== 'frame-ancestors')
    expect([...meta.keys()]).toEqual(verwacht)
    for (const d of verwacht) expect(meta.get(d), d).toEqual(csp.get(d))
  })

  it.each(['connect-src', 'script-src', 'style-src', 'object-src', 'base-uri', 'default-src'])('bevat %s', (d) => {
    expect(meta.has(d)).toBe(true)
  })
})

describe('Meta-CSP in index.html (vangnet)', () => {
  it('img-src is gelijk aan die van de header', () => {
    const doc = new DOMParser().parseFromString(indexHtml, 'text/html')
    const meta = doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? ''
    expect([...(parseCsp(meta).get('img-src') ?? [])].sort()).toEqual(bronnen('img-src'))
  })
})

describe('Drift met docs/hosting/bunny.md', () => {
  // De Edge Rules worden manueel overgetypt uit dat document. Wijkt het af van de JSON, dan
  // stelt iemand de verkeerde waarde in. De smoke-check na de deploy vangt het live op; deze
  // test al bij de PR.
  it.each(Object.entries(headers))('bevat %s letterlijk', (naam, waarde) => {
    expect(bunnyMd).toContain(naam)
    expect(bunnyMd).toContain(waarde)
  })

  it.each(cache.map((r) => [r.patroon, r.cacheControl]))('bevat de cacheregel %s → %s', (_patroon, cacheControl) => {
    expect(bunnyMd).toContain(cacheControl)
  })
})

describe('CSP per pad (#108, ADR-0017)', () => {
  it('alleen /sw.js heeft een eigen CSP, met alleen connect-src \'self\' als verruiming', () => {
    expect(Object.keys(paden)).toEqual(['/sw.js'])
    const sw = parseCsp(paden['/sw.js']['Content-Security-Policy'])
    expect([...sw.keys()].sort()).toEqual(['connect-src', 'default-src'])
    expect(sw.get('default-src')).toEqual(["'none'"])
    expect(sw.get('connect-src')).toEqual(["'self'"])
  })

  it('de pagina\'s houden connect-src zonder \'self\' (ADR-0002, ADR-0017 punt 3)', () => {
    expect(bronnen('connect-src')).not.toContain("'self'")
  })

  // #108, review: een patroon als */sw.js raakt ook /?x=/sw.js als Bunny de querystring meeneemt,
  // en dan krijgt een pagina de smalle CSP van de worker (zonder frame-ancestors). Daarom exacte
  // URL's, één per hostnaam uit "hostnamen", en die lijst moet één-op-één in bunny.md staan.
  const paragraaf2 = bunnyMd.slice(bunnyMd.indexOf('## 2.'), bunnyMd.indexOf('## 3.'))
  const regel8 = paragraaf2.slice(paragraaf2.indexOf('8. **CSP van de service worker**'), paragraaf2.indexOf('9. **'))
  const regel1 = paragraaf2.slice(paragraaf2.indexOf('Triggers van regel 1'), paragraaf2.indexOf('1. **CSP**'))

  it('bunny.md beschrijft regel 8 met letterlijk dezelfde waarde', () => {
    expect(regel8).toContain(paden['/sw.js']['Content-Security-Policy'])
  })

  it('de hostnamen van de Pull Zone zijn exact app.binnenzak.be en binnenzak.b-cdn.net', () => {
    expect(hostnamen).toEqual(['app.binnenzak.be', 'binnenzak.b-cdn.net'])
  })

  it.each(Object.keys(paden))('regel 1 (Match None) en regel 8 triggeren op elke exacte URL van %s', (pad) => {
    const urls = edgeRuleUrls(config, pad)
    expect(urls.length).toBeGreaterThan(0)
    expect(regel1).toMatch(/Match All/)
    expect(regel1).toMatch(/Match None/)
    for (const url of urls) {
      expect(regel1, url).toContain(`\`${url}\``)
      expect(regel8, url).toContain(`\`${url}\``)
    }
  })

  it('een patroon met * vóór een pad uit "paden" staat in bunny.md alleen als waarschuwing ("nooit"), nooit als trigger', () => {
    for (const pad of Object.keys(paden)) {
      const regels = bunnyMd.split('\n').filter((r) => r.includes(`*${pad}`))
      for (const r of regels) expect(r).toMatch(/nooit/i)
    }
  })

  it('elke https-URL naar een pad uit "paden" in bunny.md hoort bij een hostnaam uit "hostnamen" (geen vergeten of extra host)', () => {
    for (const pad of Object.keys(paden)) {
      const escaped = pad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const hosts = new Set([...bunnyMd.matchAll(new RegExp(`https://([a-z0-9.-]+)${escaped}(?![A-Za-z0-9._~/-])`, 'g'))].map((m) => m[1]))
      expect([...hosts].sort()).toEqual([...hostnamen].sort())
    }
  })

  it('regel 9 (301 van /gezinsplan) noemt dezelfde hostnamen', () => {
    const regel9 = paragraaf2.slice(paragraaf2.indexOf('9. **'), paragraaf2.indexOf('Geen Edge Rule voor de oude links'))
    for (const h of hostnamen) expect(regel9).toContain(`\`https://${h}/gezinsplan\``)
  })
})
