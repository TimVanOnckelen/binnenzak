import { describe, expect, it } from 'vitest'
import headersRaw from '../../../hosting/security-headers.json?raw'
import indexHtml from '../index.html?raw'
import gezinsplanIndexHtml from '../../gezinsplan/index.html?raw'
import { laadSecurityHeaders, parseCsp, valideerSecurityHeaders } from '../../../scripts/security-headers.mjs'
import { cspMeta } from '../../../scripts/vite-csp-meta.mjs'

/*
 * #177: de CSP van Signaleringsplan is die van Gezinsplan (ADR-0001, spec §10 punt 2). Er is één
 * bron (hosting/security-headers.json) en één plugin (scripts/vite-csp-meta.mjs); deze test bewaakt
 * dat de app niets eigens toevoegt of weglaat. De inhoud van de CSP zelf bewaakt
 * apps/gezinsplan/src/securityHeaders.test.ts.
 */

const { headers } = valideerSecurityHeaders(JSON.parse(headersRaw))
const policy = headers['Content-Security-Policy']
const doc = (html: string) => new DOMParser().parseFromString(html, 'text/html')
const metaCspIn = (html: string) =>
  [...doc(html).querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].map((m) => m.getAttribute('content'))

/** De index.html zoals de build ze schrijft (alleen de stap van de CSP-plugin). */
function gebouwd(html: string): string {
  const plugin = cspMeta(laadSecurityHeaders()) as unknown as { transformIndexHtml: { handler: (h: string) => string } }
  return plugin.transformIndexHtml.handler(html)
}

describe('CSP gelijk aan die van Gezinsplan', () => {
  it('de meta-CSP in index.html is dezelfde als in apps/gezinsplan/index.html', () => {
    expect(metaCspIn(indexHtml)).toEqual(metaCspIn(gezinsplanIndexHtml))
    expect(metaCspIn(indexHtml)).toHaveLength(1)
  })

  it('de build zet voor beide apps exact dezelfde meta-CSP vooraan, vóór elk script', () => {
    const app = gebouwd(indexHtml)
    const gezinsplan = gebouwd(gezinsplanIndexHtml)
    expect(metaCspIn(app)).toEqual(metaCspIn(gezinsplan))
    // De eerste is de volledige policy van de header (zonder frame-ancestors, dat niet in een meta werkt).
    const eerste = parseCsp(metaCspIn(app)[0] ?? '')
    for (const [d, bronnen] of parseCsp(policy)) if (d !== 'frame-ancestors') expect(eerste.get(d), d).toEqual(bronnen)
    const volgorde = [...doc(app).querySelectorAll('meta[http-equiv], script')].map((e) => e.tagName)
    expect(volgorde.slice(0, 2)).toEqual(['META', 'META'])
  })

  it('connect-src heeft geen domein buiten hosting/security-headers.json', () => {
    const app = parseCsp(metaCspIn(gebouwd(indexHtml))[0] ?? '')
    expect(app.get('connect-src')).toEqual(parseCsp(policy).get('connect-src'))
  })
})

describe('index.html laadt niets van buiten de eigen origin', () => {
  it.each(['link[href]', 'script[src]', 'img[src]', 'iframe', 'object', 'embed', 'base'])('geen %s met een absolute of protocol-relatieve URL', (selector) => {
    for (const el of doc(indexHtml).querySelectorAll(selector)) {
      const url = el.getAttribute('href') ?? el.getAttribute('src') ?? ''
      expect(url, el.outerHTML).not.toMatch(/^(?:[a-z][a-z0-9+.-]*:|[/\\]{2})/i)
    }
  })

  it('geen inline script en geen style-attribuut (de CSP laat ze niet toe)', () => {
    for (const s of doc(indexHtml).querySelectorAll('script')) expect(s.textContent?.trim()).toBe('')
    expect(indexHtml).not.toMatch(/\sstyle=/)
  })

  it('lang is nl-BE (WCAG 3.1.1)', () => {
    expect(doc(indexHtml).documentElement.lang).toBe('nl-BE')
  })
})
