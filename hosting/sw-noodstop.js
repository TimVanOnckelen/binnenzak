/*
 * Noodstop voor de service worker (#108, docs/hosting/bunny.md §7). Niet in de build.
 * Gebruik: zet deze inhoud bij een rollback in de File Manager van de Storage Zone als /sw.js.
 * Browsers halen /sw.js bij een navigatie opnieuw op; deze versie wist onze caches, heft zichzelf
 * op en laat de open tabbladen herladen, zodat alles weer rechtstreeks van Bunny komt.
 */
'use strict'
self.addEventListener('install', function () { self.skipWaiting() })
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (namen) { return Promise.all(namen.filter(function (n) { return n.indexOf('binnenzak-shell-') === 0 }).map(function (n) { return caches.delete(n) })) })
      .then(function () { return self.registration.unregister() })
      .then(function () { return self.clients.matchAll({ type: 'window' }) })
      .then(function (tabs) { tabs.forEach(function (tab) { tab.navigate(tab.url) }) }),
  )
})
