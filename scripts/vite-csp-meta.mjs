// Vite-plugin voor de meta-CSP (#2), gedeeld door elke app die een index.html bouwt (#106).
//
// Waarom een gedeeld bestand: de shell (apps/shell) en Gezinsplan moeten exact dezelfde tweede
// laag krijgen (shell.md §8). Een kopie per app zou kunnen uiteenlopen, en dan beschermt één
// van beide pagina's stil minder.
//
// Bewust zonder dependencies, net als security-headers.mjs: het type `Plugin` staat alleen in
// vite-csp-meta.d.mts.

import { laadSecurityHeaders, metaCsp } from './security-headers.mjs'

const CHARSET = /<meta charset="UTF-8" \/>/

/**
 * Zet de CSP uit hosting/security-headers.json ook als meta-tag in de gebouwde index.html (#2).
 * Waarom: de header komt uit manuele Edge Rules bij Bunny. Ontbreekt of verschilt er een, dan
 * houdt deze tweede laag connect-src, script-src, style-src, object-src en base-uri toch aan
 * (ADR-0001, architectuur §8.1). frame-ancestors werkt niet in een meta-tag en blijft alleen
 * in de header en X-Frame-Options.
 * Alleen bij de build: de dev-server van Vite heeft inline scripts en een websocket nodig.
 * Meteen na <meta charset>: de policy moet gelden vóór het eerste script dat Vite in <head> zet.
 * metaCsp weigert ", <, > en &, dus de waarde kan het attribuut niet verlaten.
 */
export function cspMeta(securityHeaders = laadSecurityHeaders()) {
  const content = metaCsp(securityHeaders.headers['Content-Security-Policy'] ?? '')
  return {
    name: 'binnenzak-csp-meta',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        // Liever een kapotte build dan een build zonder tweede laag.
        if (!CHARSET.test(html)) throw new Error('cspMeta: <meta charset="UTF-8" /> niet gevonden in index.html')
        return html.replace(CHARSET, `$&\n    <meta http-equiv="Content-Security-Policy" content="${content}" />`)
      },
    },
  }
}
