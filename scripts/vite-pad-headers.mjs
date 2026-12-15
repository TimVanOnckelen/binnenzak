// Vite-plugin voor de headers per pad in `vite preview` (#108, ADR-0017).
//
// Waarom: hosting/security-headers.json geeft /sw.js een eigen, smalle CSP (blok "paden"). Bunny
// doet dat met een eigen Edge Rule (docs/hosting/bunny.md §2, regel 8). De e2e-tests draaien tegen
// `vite preview`, dus ook daar moet /sw.js precies die ene CSP krijgen, anders test de e2e een
// andere situatie dan productie.
//
// Hoe: Vite zet `preview.headers` met res.setHeader vlak voordat het bestand vertrekt. Een
// middleware die eerder loopt, kan die waarde dus niet gewoon zetten (ze wordt overschreven). Daarom
// vangt deze middleware writeHead op en zet ze de CSP van het pad als laatste. setHeader vervangt de
// waarde: er komt nooit een tweede CSP-header bij (apps/shell/e2e/s0-sw-csp.spec.ts controleert dat).
// Node roept writeHead ook aan bij een impliciete header (res.end zonder writeHead).
//
// Alleen in `vite preview`, niet in de dev-server: die heeft geen CSP (HMR).
// Bewust zonder dependencies, net als security-headers.mjs.

import { headersVoorPad, laadSecurityHeaders } from './security-headers.mjs'

/** De middleware los, zodat ze zonder Vite te testen is (vite-pad-headers.test.mjs). */
export function padHeadersMiddleware(securityHeaders = laadSecurityHeaders()) {
  const paden = securityHeaders.paden ?? {}
  return function binnenzakPadHeaders(req, res, next) {
    let pad
    try {
      pad = new URL(req.url ?? '/', 'http://localhost').pathname
    } catch {
      return next()
    }
    if (!Object.prototype.hasOwnProperty.call(paden, pad)) return next()
    const eigen = headersVoorPad(securityHeaders, pad)
    const writeHead = res.writeHead
    res.writeHead = function (...args) {
      for (const naam of Object.keys(paden[pad])) res.setHeader(naam, eigen[naam])
      return writeHead.apply(this, args)
    }
    next()
  }
}

/** Geeft elk pad uit "paden" in hosting/security-headers.json zijn eigen CSP in `vite preview`. */
export function padHeaders(securityHeaders = laadSecurityHeaders()) {
  const middleware = padHeadersMiddleware(securityHeaders)
  return {
    name: 'binnenzak-pad-headers',
    configurePreviewServer(server) {
      // Rechtstreeks (geen teruggegeven functie): de middleware moet vóór de statische bestanden lopen.
      server.middlewares.use(middleware)
    },
  }
}
