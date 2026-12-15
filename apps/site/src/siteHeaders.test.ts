import { describe, expect, it } from 'vitest'
import siteRaw from '../../../hosting/site-security-headers.json?raw'
import appRaw from '../../../hosting/security-headers.json?raw'
import { parseCsp, valideerSecurityHeaders } from '../../../scripts/security-headers.mjs'

// Bewaakt ADR-0014 punt 3 en spec website §4.5 (#110). De site krijgt dezelfde zes
// security-headers als de app; alleen de CSP verschilt (strenger). Wie één van de twee
// bestanden aanpast zonder het andere, krijgt hier een rode test in plaats van een site die
// stil zwakker is dan de app.

const site = valideerSecurityHeaders(JSON.parse(siteRaw))
const app = valideerSecurityHeaders(JSON.parse(appRaw))
const CSP = 'Content-Security-Policy'

describe('hosting/site-security-headers.json (T10)', () => {
  it('is geldig volgens het schema van de app-headers', () => {
    expect(site.headers[CSP]).toBeTruthy()
  })

  it('heeft geen cacheregels: de Pull Zone van de site zet 5 minuten (spec §4.5)', () => {
    expect(site.cache).toEqual([])
  })

  it('heeft precies dezelfde headernamen als de app', () => {
    expect(Object.keys(site.headers).sort()).toEqual(Object.keys(app.headers).sort())
  })

  it.each(Object.keys(app.headers).filter((n) => n !== CSP))('%s is gelijk aan die van de app', (naam) => {
    expect(site.headers[naam]).toBe(app.headers[naam])
  })

  it("de CSP is exact die van spec §4.5 (ADR-0014 met script-src 'none')", () => {
    const csp = parseCsp(site.headers[CSP])
    expect(Object.fromEntries(csp)).toEqual({
      'default-src': ["'none'"],
      'script-src': ["'none'"],
      'style-src': ["'self'"],
      'img-src': ["'self'", 'data:'],
      'font-src': ["'self'"],
      'connect-src': ["'none'"],
      'frame-ancestors': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'none'"],
      'object-src': ["'none'"],
    })
  })
})
