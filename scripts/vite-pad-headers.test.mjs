// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { padHeaders, padHeadersMiddleware } from './vite-pad-headers.mjs'
import { laadSecurityHeaders } from './security-headers.mjs'

// #108, ADR-0017: in `vite preview` krijgt /sw.js precies één CSP, de smalle uit "paden".

const config = laadSecurityHeaders()
const GEWOON = config.headers['Content-Security-Policy']
const SMAL = config.paden['/sw.js']['Content-Security-Policy']

/** Een nep-ServerResponse die, zoals Vite, eerst de gewone headers zet en dan writeHead aanroept. */
function nepAntwoord() {
  const headers = new Map()
  const res = {
    setHeader: (n, v) => headers.set(n.toLowerCase(), v),
    writeHead() {
      return this
    },
  }
  return { res, headers }
}

function serveer(url) {
  const { res, headers } = nepAntwoord()
  let verder = false
  padHeadersMiddleware(config)({ url }, res, () => {
    verder = true
  })
  // Wat Vite daarna doet: de gewone preview-headers, dan writeHead.
  for (const [n, v] of Object.entries(config.headers)) res.setHeader(n, v)
  res.writeHead(200)
  return { headers, verder }
}

describe('padHeadersMiddleware (#108)', () => {
  it('geeft /sw.js de smalle CSP, ook na de gewone preview-headers', () => {
    const { headers, verder } = serveer('/sw.js')
    expect(verder).toBe(true)
    expect(headers.get('content-security-policy')).toBe(SMAL)
    // De andere headers blijven die van "headers".
    expect(headers.get('x-frame-options')).toBe(config.headers['X-Frame-Options'])
  })

  it('ook met een querystring', () => {
    expect(serveer('/sw.js?v=1').headers.get('content-security-policy')).toBe(SMAL)
  })

  it.each(['/', '/index.html', '/gezinsplan/', '/gezinsplan/sw.js', '/sw.js.map', '/assets/sw.js'])('laat %s bij de gewone CSP', (url) => {
    expect(serveer(url).headers.get('content-security-policy')).toBe(GEWOON)
  })

  it('de plugin hangt de middleware rechtstreeks in (vóór de statische bestanden)', () => {
    const gebruikt = []
    const terug = padHeaders(config).configurePreviewServer({ middlewares: { use: (f) => gebruikt.push(f) } })
    expect(terug).toBeUndefined()
    expect(gebruikt).toHaveLength(1)
  })
})
