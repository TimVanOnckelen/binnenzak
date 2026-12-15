/*
 * Service worker van binnenzak (#108, ADR-0017, shell.md §7). Eén worker voor de hele origin
 * (/sw.js, scope /), geregistreerd door de launcher en door elke app, alleen in de modus `personal`.
 *
 * Dit is een sjabloon: scripts/maak-sw.mjs vult na de build PRECACHE (de lijst met eigen
 * bestanden) en BUILD_ID (een SHA-256 over die bestanden) in en schrijft dist/sw.js.
 *
 * Waarom handgeschreven, zonder imports of dependency: dit bestand ziet elk verzoek van de pagina's.
 * Het moet klein genoeg zijn om volledig te lezen en na te kijken (ADR-0017, privacy-guard).
 *
 * Wat de worker doet, en waarom niet meer:
 * - Hij beantwoordt alleen GET-verzoeken naar de eigen origin, voor paden uit de precache-lijst.
 *   Alle andere verzoeken (andere origins zoals graph.microsoft.com of api.binnenzak.be, POST,
 *   onbekende paden, iets met een querystring) raakt hij niet aan: geen respondWith, dus de
 *   browser behandelt ze alsof er geen worker is, met de CSP van de pagina. Zo komt er nooit een
 *   API-antwoord, token of document in de cache (shell.md §7.2).
 * - De pagina's (/, /gezinsplan/ en hun index.html) gaan netwerk eerst: een nieuwe deploy is meteen
 *   zichtbaar. Alleen zonder verbinding komt de gecachete pagina van dat pad.
 * - De gehashte bestanden gaan cache eerst: hun naam verandert bij elke wijziging.
 * - Geen skip-waiting en geen claim van open tabbladen: een nieuwe worker neemt pas over als alle tabbladen
 *   dicht zijn, zodat een open plan nooit midden in een sessie een andere versie van de code krijgt.
 * - Hij logt niets en stuurt niets: de CSP van /sw.js laat alleen connect-src 'self' toe.
 */
'use strict'

var PRECACHE = __PRECACHE__
var BUILD_ID = __BUILD_ID__
var PREFIX = 'binnenzak-shell-'
var CACHE = PREFIX + BUILD_ID
var LIJST = new Set(PRECACHE)
// De pagina's: netwerk eerst. Een navigatie met querystring (/gezinsplan/?sessie=…) valt zonder
// netwerk terug op de pagina van hetzelfde pad.
var PAGINAS = new Set(['/', '/index.html', '/gezinsplan/', '/gezinsplan/index.html'])

self.addEventListener('install', function (event) {
  // addAll is alles of niets: ontbreekt één bestand (of ontbreekt de Edge Rule voor /sw.js, zodat
  // connect-src 'self' niet geldt), dan faalt de installatie en blijft alles zoals zonder worker.
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE)
    }),
  )
})

self.addEventListener('activate', function (event) {
  // Alleen onze eigen oude caches; andere caches op de origin zijn niet van ons.
  event.waitUntil(
    caches.keys().then(function (namen) {
      return Promise.all(
        namen
          .filter(function (naam) {
            return naam.indexOf(PREFIX) === 0 && naam !== CACHE
          })
          .map(function (naam) {
            return caches.delete(naam)
          }),
      )
    }),
  )
})

function uitCache(pad) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(pad)
  })
}

self.addEventListener('fetch', function (event) {
  var request = event.request
  if (request.method !== 'GET') return
  var url
  try {
    url = new URL(request.url)
  } catch {
    return
  }
  if (url.origin !== self.location.origin) return

  if (PAGINAS.has(url.pathname) && LIJST.has(url.pathname)) {
    // Een pagina met querystring alleen als navigatie: een fetch() van de pagina met querystring
    // hoort niet bij de app-shell.
    if (url.search !== '' && request.mode !== 'navigate') return
    event.respondWith(
      fetch(request).catch(function () {
        return uitCache(url.pathname).then(function (antwoord) {
          return antwoord || Response.error()
        })
      }),
    )
    return
  }

  // Gehashte bestanden en eigen afbeeldingen: exact pad uit de lijst, zonder querystring.
  if (url.search !== '' || url.hash !== '' || !LIJST.has(url.pathname)) return
  event.respondWith(
    uitCache(url.pathname).then(function (antwoord) {
      return antwoord || fetch(request)
    }),
  )
})
