/*
 * Testworker voor S4 (#108, shell.md §7.4), alleen in de e2e-build in de modus `shared`.
 * Vult een cache zonder netwerk (cache.put), zodat de test kan nagaan dat de start in `shared` de
 * registratie opheft en Cache Storage leegmaakt. Fictieve inhoud.
 */
'use strict'
self.addEventListener('install', function (event) {
  event.waitUntil(caches.open('binnenzak-shell-test').then(function (c) { return c.put('/test', new Response('test')) }))
})
