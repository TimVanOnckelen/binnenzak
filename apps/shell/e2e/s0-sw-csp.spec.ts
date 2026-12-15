import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { laadSecurityHeaders } from '../../../scripts/security-headers.mjs'

/*
 * Spike S0 van #108 (shell.md §7.1 en §11), blijvend als regressietest. Telkens in Chromium, en in
 * WebKit met PLAYWRIGHT_WEBKIT=1 (CI-job e2e-webkit, B-52).
 *
 * 1. Een worker met de gewone CSP kan zijn eigen bestanden niet cachen; met de smalle CSP op /sw.js
 *    wel. Dat bewijst dat ADR-0017 nodig is. Faalt punt 1 ooit omdat de gewone CSP het toch
 *    toelaat, dan is de eigen CSP voor /sw.js overbodig: meld het aan de PO, pas de ADR niet aan.
 * 2. `vite preview` geeft /sw.js precies één CSP, de smalle (scripts/vite-pad-headers.mjs).
 * 3. `vite preview` met appType mpa serveert /gezinsplan/ en geeft 404 op een onbekend pad (B-50).
 * 4. Een persistente context behoudt IndexedDB als de server op dezelfde poort wisselt (de techniek
 *    van V5 in verhuizing.spec.ts).
 *
 * Punten 1 en 4 draaien tegen een eigen, minimale Node-server op localhost, zonder Vite: zo hangt de
 * uitkomst alleen af van de browser en de headers. Alleen fictieve gegevens, geen verzoek buiten
 * localhost.
 */

test.use({ serviceWorkers: 'allow' })

const config = laadSecurityHeaders()
const GEWOON = config.headers['Content-Security-Policy']
const SMAL = config.paden['/sw.js']['Content-Security-Policy']

/** Een worker die bij de installatie `/` probeert te cachen en de uitkomst in een cache noteert. */
const SPIKE_WORKER = `
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open('s0').then(function (c) { return c.addAll(['/']) })
      .then(function () { return 'gelukt' }, function (e) { return (e && e.name) || 'fout' })
      .then(function (uitkomst) { return caches.open('s0-uitslag').then(function (c) { return c.put('/uitslag', new Response(uitkomst)) }) })
  )
})
`

function luister(server: Server, poort = 0): Promise<number> {
  return new Promise((ok) => server.listen(poort, 'localhost', () => ok((server.address() as { port: number }).port)))
}
// closeAllConnections: de browser houdt keep-alive-verbindingen open, en close() wacht daar anders op.
const sluit = (server: Server) =>
  new Promise<void>((ok) => {
    server.close(() => ok())
    server.closeAllConnections()
  })

test('S0.1: met de gewone CSP faalt cache.addAll in de worker, met de smalle CSP op /sw.js lukt het', async ({ browser }) => {
  for (const [csp, verwacht] of [
    [GEWOON, 'TypeError'],
    [SMAL, 'gelukt'],
  ] as const) {
    const server = createServer((req, res) => {
      const pad = new URL(req.url ?? '/', 'http://localhost').pathname
      // De pagina altijd met de gewone CSP; alleen /sw.js wisselt.
      res.setHeader('Content-Security-Policy', pad === '/sw.js' ? csp : GEWOON)
      if (pad === '/sw.js') {
        res.setHeader('Content-Type', 'text/javascript')
        res.end(SPIKE_WORKER)
        return
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end('<!doctype html><title>s0</title><p>s0</p>')
    })
    const poort = await luister(server)
    const context = await browser.newContext({ serviceWorkers: 'allow' })
    try {
      const page = await context.newPage()
      await page.goto(`http://localhost:${poort}/`)
      const uitkomst = await page.evaluate(async () => {
        await navigator.serviceWorker.register('/sw.js', { scope: '/' })
        for (let i = 0; i < 100; i++) {
          if ((await caches.keys()).includes('s0-uitslag')) {
            const r = await (await caches.open('s0-uitslag')).match('/uitslag')
            if (r) return r.text()
          }
          await new Promise((ok) => setTimeout(ok, 50))
        }
        return 'geen uitslag'
      })
      expect(uitkomst, csp === SMAL ? 'smalle CSP' : 'gewone CSP').toBe(verwacht)
    } finally {
      await context.close()
      await sluit(server)
    }
  }
})

test('S0.2: vite preview geeft /sw.js precies één CSP, de smalle; de pagina\'s houden de gewone', async ({ request }) => {
  const sw = await request.get('/sw.js')
  expect(sw.status()).toBe(200)
  const csp = sw.headersArray().filter((h) => h.name.toLowerCase() === 'content-security-policy')
  expect(csp.map((h) => h.value)).toEqual([SMAL])
  // /?x=/sw.js en /gezinsplan/?x=/sw.js: dezelfde controle als controle-live (bunny.md §2). Een pagina
  // waarvan de URL op /sw.js eindigt, blijft een pagina en krijgt de gewone CSP.
  for (const pad of ['/', '/gezinsplan/', '/?x=/sw.js', '/gezinsplan/?x=/sw.js']) {
    const res = await request.get(pad)
    expect(res.headersArray().filter((h) => h.name.toLowerCase() === 'content-security-policy').map((h) => h.value), pad).toEqual([GEWOON])
  }
})

test('S0.3: appType mpa serveert /gezinsplan/ als gezinsplan/index.html; een onbekend pad geeft 404', async ({ request }) => {
  const app = await request.get('/gezinsplan/')
  expect(app.status()).toBe(200)
  expect(await app.text()).toContain('<title>Gezinsplan</title>')
  for (const pad of ['/gezinsplan/bestaat-niet', '/bestaat-niet']) expect((await request.get(pad)).status(), pad).toBe(404)
})

test('S0.4: een persistente context behoudt IndexedDB als de server op dezelfde poort wisselt', async ({ playwright, browserName }, testInfo) => {
    const browserType = playwright[browserName]
  const pagina = (welke: string) =>
    createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end(`<!doctype html><title>${welke}</title><p>${welke}</p>`)
    })
  const eerste = pagina('oud')
  const poort = await luister(eerste)
  const profiel = mkdtempSync(join(tmpdir(), 'binnenzak-s0-'))
  const context = await browserType.launchPersistentContext(profiel, { channel: testInfo.project.use.channel })
  try {
    const page = await context.newPage()
    await page.goto(`http://localhost:${poort}/`)
    await page.evaluate(
      () =>
        new Promise<void>((ok, fout) => {
          const req = indexedDB.open('s0', 1)
          req.onupgradeneeded = () => req.result.createObjectStore('s').put('fictief', 'k')
          req.onsuccess = () => {
            req.result.close()
            ok()
          }
          req.onerror = () => fout(req.error)
        }),
    )
    await sluit(eerste)
    const tweede = pagina('nieuw')
    await luister(tweede, poort)
    try {
      await page.goto(`http://localhost:${poort}/`)
      await expect(page).toHaveTitle('nieuw')
      const waarde = await page.evaluate(
        () =>
          new Promise<unknown>((ok, fout) => {
            const req = indexedDB.open('s0', 1)
            req.onsuccess = () => {
              const r = req.result.transaction('s').objectStore('s').get('k')
              r.onsuccess = () => {
                req.result.close()
                ok(r.result)
              }
            }
            req.onerror = () => fout(req.error)
          }),
      )
      expect(waarde).toBe('fictief')
    } finally {
      await sluit(tweede)
    }
  } finally {
    await context.close()
    rmSync(profiel, { recursive: true, force: true })
  }
})
