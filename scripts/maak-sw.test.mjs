// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CACHE_PREFIX, buildId, maakSw, precacheLijst } from './maak-sw.mjs'

// #108, ADR-0017, shell.md §7.2: de precache-lijst bevat alleen eigen statische bestanden, de
// worker beantwoordt alleen GET op de eigen origin voor paden uit die lijst, en de build blijft
// reproduceerbaar.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SJABLOON = readFileSync(join(ROOT, 'apps', 'shell', 'sw', 'sw.js'), 'utf8')

const mappen = []
afterEach(() => {
  for (const m of mappen.splice(0)) rmSync(m, { recursive: true, force: true })
})

function maakDist(bestanden = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'binnenzak-sw-'))
  mappen.push(dir)
  const standaard = {
    'index.html': '<!doctype html><p>launcher</p>',
    'assets/index-AbC123.js': 'console.log(1)',
    'assets/index-AbC123.js.map': '{}',
    'assets/index-XyZ.css': 'body{}',
    'gezinsplan/index.html': '<!doctype html><p>gezinsplan</p>',
    'gezinsplan/assets/index-Q1.js': 'x',
    'gezinsplan/favicon.svg': '<svg/>',
    'gezinsplan/icons/icon-192.png': 'png',
    'gezinsplan/images/package.png': 'png',
    ...bestanden,
  }
  for (const [pad, inhoud] of Object.entries(standaard)) {
    if (inhoud === null) continue
    mkdirSync(dirname(join(dir, pad)), { recursive: true })
    writeFileSync(join(dir, pad), inhoud)
  }
  return dir
}

describe('precacheLijst', () => {
  it('bevat de pagina\'s, de assets en de eigen afbeeldingen en iconen; geen .map en geen sw.js', () => {
    const dist = maakDist({ 'sw.js': 'oud' })
    expect(precacheLijst(dist)).toEqual([
      '/',
      '/assets/index-AbC123.js',
      '/assets/index-XyZ.css',
      '/gezinsplan/',
      '/gezinsplan/assets/index-Q1.js',
      '/gezinsplan/favicon.svg',
      '/gezinsplan/icons/icon-192.png',
      '/gezinsplan/images/package.png',
      '/gezinsplan/index.html',
      '/index.html',
    ])
  })

  it('geen enkel pad heeft een querystring of fragment', () => {
    for (const p of precacheLijst(maakDist())) expect(p).not.toMatch(/[?#]/)
  })

  it('weigert een bestandsnaam met onverwachte tekens (die zou de lijst in sw.js kunnen breken)', () => {
    expect(() => precacheLijst(maakDist({ 'assets/a"b.js': 'x' }))).toThrow(/bestandsnaam/)
    expect(() => precacheLijst(maakDist({ 'assets/a b.js': 'x' }))).toThrow(/bestandsnaam/)
  })

  it('weigert een dist zonder index.html van de launcher of van Gezinsplan', () => {
    expect(() => precacheLijst(maakDist({ 'index.html': null }))).toThrow(/index\.html/)
    expect(() => precacheLijst(maakDist({ 'gezinsplan/index.html': null }))).toThrow(/gezinsplan\/index\.html/)
  })

  it('slaat verborgen bestanden over', () => {
    expect(precacheLijst(maakDist({ '.DS_Store': 'x' }))).not.toContain('/.DS_Store')
  })
})

describe('buildId', () => {
  it('is deterministisch en hangt af van de inhoud van elk bestand', async () => {
    const a = maakDist()
    const b = maakDist()
    expect(await buildId(a, precacheLijst(a))).toBe(await buildId(b, precacheLijst(b)))
    const c = maakDist({ 'gezinsplan/favicon.svg': '<svg />' })
    expect(await buildId(c, precacheLijst(c))).not.toBe(await buildId(a, precacheLijst(a)))
    expect(await buildId(a, precacheLijst(a))).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('maakSw', () => {
  it('schrijft dist/sw.js zonder placeholders, met de lijst en het build-ID', async () => {
    const dist = maakDist()
    const { lijst, id } = await maakSw(dist)
    const sw = readFileSync(join(dist, 'sw.js'), 'utf8')
    expect(sw).not.toMatch(/__PRECACHE__|__BUILD_ID__/)
    expect(sw).toContain(JSON.stringify(id))
    for (const p of lijst) expect(sw).toContain(JSON.stringify(p))
    // Geldige JavaScript.
    expect(() => new vm.Script(sw)).not.toThrow()
  })

  it('twee keer na elkaar geeft byte voor byte hetzelfde (reproduceerbaar), ook met een oude sw.js in dist', async () => {
    const dist = maakDist()
    await maakSw(dist)
    const eerste = readFileSync(join(dist, 'sw.js'))
    await maakSw(dist)
    expect(readFileSync(join(dist, 'sw.js')).equals(eerste)).toBe(true)
  })
})

describe('het sjabloon apps/shell/sw/sw.js', () => {
  it('heeft geen imports, geen importScripts, geen eval en logt niets', () => {
    expect(SJABLOON).not.toMatch(/\bimport\b|importScripts|\beval\b|new Function|console\./)
    expect(SJABLOON).not.toMatch(/skipWaiting|clients\.claim/)
    expect(SJABLOON).not.toMatch(/https?:\/\//)
  })
})

/*
 * Het gedrag van de worker, in node:vm met een nep-`self`. Bewust geen browser: zo kan elk pad
 * van de fetch-handler zonder netwerk getest worden. De e2e (apps/shell/e2e/sw.spec.ts) test de
 * worker in een echte browser.
 */
describe('de worker (node:vm)', () => {
  const ORIGIN = 'https://app.binnenzak.be'
  const LIJST = ['/', '/index.html', '/gezinsplan/', '/gezinsplan/index.html', '/assets/a-1.js', '/gezinsplan/assets/b-2.js']
  const ID = 'a'.repeat(64)

  function laadWorker({ netwerk = vi.fn(async (req) => new Response(`net:${new URL(req.url).pathname}`)), bestaandeCaches = [] } = {}) {
    const listeners = {}
    const opslag = new Map(bestaandeCaches.map((n) => [n, new Map()]))
    const caches = {
      open: vi.fn(async (naam) => {
        if (!opslag.has(naam)) opslag.set(naam, new Map())
        const c = opslag.get(naam)
        return {
          addAll: vi.fn(async (paden) => {
            for (const p of paden) c.set(new URL(p, ORIGIN).href, new Response(`cache:${p}`))
          }),
          match: vi.fn(async (req) => {
            const r = c.get(new URL(typeof req === 'string' ? req : req.url, ORIGIN).href)
            return r ? r.clone() : undefined
          }),
        }
      }),
      keys: vi.fn(async () => [...opslag.keys()]),
      delete: vi.fn(async (n) => opslag.delete(n)),
    }
    const self = {
      location: new URL(`${ORIGIN}/sw.js`),
      addEventListener: (type, fn) => {
        listeners[type] = fn
      },
    }
    const code = SJABLOON.replace('__PRECACHE__', JSON.stringify(LIJST)).replace('__BUILD_ID__', JSON.stringify(ID))
    vm.runInNewContext(code, { self, caches, fetch: netwerk, URL, Response, Promise, Object, Set, Array, String })
    return { listeners, caches, opslag, netwerk }
  }

  const event = (props) => {
    let antwoord
    let wacht
    return {
      ...props,
      respondWith: vi.fn((p) => {
        antwoord = p
      }),
      waitUntil: vi.fn((p) => {
        wacht = p
      }),
      get antwoord() {
        return antwoord
      },
      get wacht() {
        return wacht
      },
    }
  }
  const verzoek = (url, { method = 'GET', mode = 'cors' } = {}) => ({ url: new URL(url, ORIGIN).href, method, mode })

  it('install vult de cache binnenzak-shell-<buildId> met de lijst; activate wist alleen oude binnenzak-shell-caches', async () => {
    const w = laadWorker({ bestaandeCaches: [`${CACHE_PREFIX}oud`, 'iets-anders'] })
    const install = event({})
    w.listeners.install(install)
    await install.wacht
    expect(w.caches.open).toHaveBeenCalledWith(`${CACHE_PREFIX}${ID}`)
    expect(w.opslag.get(`${CACHE_PREFIX}${ID}`).size).toBe(LIJST.length)
    const activate = event({})
    w.listeners.activate(activate)
    await activate.wacht
    expect([...w.opslag.keys()].sort()).toEqual([`${CACHE_PREFIX}${ID}`, 'iets-anders'])
  })

  it.each([
    ['een andere origin', verzoek('https://api.binnenzak.be/v1/token')],
    ['graph.microsoft.com', verzoek('https://graph.microsoft.com/v1.0/me')],
    ['een POST naar een pad uit de lijst', verzoek('/assets/a-1.js', { method: 'POST' })],
    ['een onbekend pad', verzoek('/onbekend.js')],
    ['een asset met querystring', verzoek('/assets/a-1.js?v=2')],
    ['een pagina met querystring die geen navigatie is', verzoek('/gezinsplan/?sessie=beeindigd')],
    ['een navigatie naar een onbekend pad', verzoek('/gezinsplan/bestaat-niet', { mode: 'navigate' })],
    ['/sw.js zelf', verzoek('/sw.js')],
    ['een ongeldige URL', { url: 'geen url', method: 'GET', mode: 'cors' }],
  ])('beantwoordt %s niet (geen respondWith)', (_naam, req) => {
    const w = laadWorker()
    const e = event({ request: req })
    w.listeners.fetch(e)
    expect(e.respondWith).not.toHaveBeenCalled()
  })

  it('een asset uit de lijst: cache eerst', async () => {
    const w = laadWorker()
    const install = event({})
    w.listeners.install(install)
    await install.wacht
    const e = event({ request: verzoek('/gezinsplan/assets/b-2.js') })
    w.listeners.fetch(e)
    expect(await (await e.antwoord).text()).toBe('cache:/gezinsplan/assets/b-2.js')
    expect(w.netwerk).not.toHaveBeenCalled()
  })

  it('een asset uit de lijst die (nog) niet in de cache staat: netwerk', async () => {
    const w = laadWorker()
    const e = event({ request: verzoek('/assets/a-1.js') })
    w.listeners.fetch(e)
    expect(await (await e.antwoord).text()).toBe('net:/assets/a-1.js')
  })

  it('een navigatie naar /gezinsplan/?sessie=…: netwerk eerst', async () => {
    const w = laadWorker()
    const e = event({ request: verzoek('/gezinsplan/?sessie=beeindigd', { mode: 'navigate' }) })
    w.listeners.fetch(e)
    expect(await (await e.antwoord).text()).toBe('net:/gezinsplan/')
  })

  it('een navigatie zonder netwerk: de gecachete pagina van dat pad', async () => {
    const w = laadWorker({ netwerk: vi.fn(async () => Promise.reject(new TypeError('offline'))) })
    const install = event({})
    // install zonder netwerk: addAll in de nep-cache gebruikt geen fetch.
    w.listeners.install(install)
    await install.wacht
    for (const [pad, verwacht] of [
      ['/', 'cache:/'],
      ['/gezinsplan/?sessie=tabblad', 'cache:/gezinsplan/'],
      ['/gezinsplan/index.html', 'cache:/gezinsplan/index.html'],
    ]) {
      const e = event({ request: verzoek(pad, { mode: 'navigate' }) })
      w.listeners.fetch(e)
      expect(await (await e.antwoord).text()).toBe(verwacht)
    }
  })

  it('zonder netwerk en zonder cache: een netwerkfout, geen verzonnen antwoord', async () => {
    const w = laadWorker({ netwerk: vi.fn(async () => Promise.reject(new TypeError('offline'))) })
    const e = event({ request: verzoek('/', { mode: 'navigate' }) })
    w.listeners.fetch(e)
    const r = await e.antwoord
    expect(r.type).toBe('error')
  })
})
