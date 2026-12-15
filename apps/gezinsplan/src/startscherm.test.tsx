import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RECENT_DATABASE, type DevicePolicy } from '@binnenzak/core'
import { examplePlan } from './model'
import { newDocumentMeta, openText, serializePlan } from './format/gezinsplan'
import { t } from './i18n'

// #104: het startscherm, het voorbeeldplan en de recente verwijzingen in de hele app (jsdom).

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement
// De sleutelring (#12, keyring.ts) is één per tabblad (module-singleton) en onthoudt de
// IndexedDB-fabriek en de sleutel van haar eerste verbinding. Waarom per test een nieuwe fabriek en
// vi.resetModules(): elke test is zo een nieuw tabblad op een leeg toestel, zonder een sleutel in
// het geheugen die niet meer bij de (gewiste) opslag past.
let idb = new IDBFactory()
const saved: string[] = []
const network = { fetch: vi.fn(), beacon: vi.fn(), xhr: vi.fn() }

beforeEach(() => {
  idb = new IDBFactory()
  vi.resetModules()
  vi.stubGlobal('indexedDB', idb)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('confirm', vi.fn(() => true))
  vi.stubGlobal('fetch', network.fetch)
  vi.stubGlobal('XMLHttpRequest', network.xhr)
  Object.defineProperty(navigator, 'sendBeacon', { value: network.beacon, configurable: true })
  saved.length = 0
  const file = serializePlan(examplePlan(), newDocumentMeta())
  const handle = (text: string) => ({
    kind: 'file',
    name: 'plan.binnenzak',
    getFile: async () => new File([text], 'plan.binnenzak', { type: 'application/json', lastModified: 1 }),
    createWritable: async () => ({
      write: async (b: Blob) => void saved.push(await b.text()),
      close: async () => {},
    }),
    queryPermission: async () => 'granted',
  })
  vi.stubGlobal('showOpenFilePicker', vi.fn(async () => [handle(file)]))
  vi.stubGlobal('showSaveFilePicker', vi.fn(async () => handle('')))
})

afterEach(async () => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
  // De IndexedDB-verbinding van de app wordt tussen tests onthouden; weggooien van de databases
  // laat ze die loslaten (versionchange), zodat de volgende test met een lege opslag begint.
  for (const { name } of await idb.databases()) idb.deleteDatabase(name!)
  await new Promise((r) => setTimeout(r, 0))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Object.values(network).forEach((fn) => fn.mockClear())
  localStorage.clear()
  sessionStorage.clear()
})

const APP_DATABASE = 'binnenzak-gezinsplan'
const SHARED: DevicePolicy = { mode: 'shared', idleTimeoutMs: 600_000, source: 'organisatie-config' }

async function renderApp(policy?: DevicePolicy) {
  const { default: App } = await import('./App')
  const { DeviceSessionContext } = await import('./deviceMode')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  const app = policy ? (
    <DeviceSessionContext.Provider value={{ policy, startWipe: null, sessionEnded: false }}>
      <App />
    </DeviceSessionContext.Provider>
  ) : (
    <App />
  )
  await act(async () => root!.render(app))
  await vi.waitFor(() => expect(host.querySelector('.loading')).toBeNull())
  await act(async () => {})
}

const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('button')]
const byText = (text: string) => buttons().find((b) => b.textContent?.includes(text))
const click = (text: string) => act(async () => byText(text)!.click())
const menuItem = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.trim() === label)!
const inputValues = () => [...host.querySelectorAll<HTMLInputElement>('.editor-pane input')].map((i) => i.value)
/** Aantal records per object store, per database; lege stores tellen niet mee. */
async function recordCounts() {
  const out: Record<string, number> = {}
  for (const { name } of await idb.databases()) {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = idb.open(name!)
      r.onsuccess = () => res(r.result)
    })
    for (const store of [...db.objectStoreNames]) {
      const count = await new Promise<number>((res) => {
        const r = db.transaction(store).objectStore(store).count()
        r.onsuccess = () => res(r.result)
      })
      if (count > 0) out[`${name}/${store}`] = count
    }
    db.close()
  }
  return out
}
/**
 * Zonder het migratiemerkteken (meta) en zonder de sleutel van dit toestel (#12, versleuteling.md
 * §3.1): geen van beide is inhoud. Een document of een recente verwijzing telt wel mee.
 */
const KEY_DATABASE = 'binnenzak-gezinsplan-sleutels'
const withoutMeta = (counts: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(counts).filter(([key]) => key !== `${APP_DATABASE}/meta` && !key.startsWith(`${KEY_DATABASE}/`)),
  )
const noNetwork = () => {
  expect(network.fetch).not.toHaveBeenCalled()
  expect(network.beacon).not.toHaveBeenCalled()
  expect(network.xhr).not.toHaveBeenCalled()
}

describe('startscherm in de app', () => {
  it('toont zonder plan het startscherm met h1, keuzes en de regels voor gratis lokaal', async () => {
    await renderApp()
    expect(host.querySelectorAll('main')).toHaveLength(1)
    expect(host.querySelector('h1')!.textContent).toBe(t('start.kop'))
    expect(host.querySelector('h2.start-title')!.textContent).toBe(t('start.titel'))
    expect(host.querySelector('.editor-pane')).toBeNull()
    expect(byText(t('start.verder'))).toBeUndefined()
    expect(host.querySelector('.start-opslag-zin')!.textContent).toBe(t('start.opslagZin'))
    // Geen bewerkknoppen in de kop zonder open plan (#135).
    const kop = host.querySelector('header')!
    expect(kop.querySelector('.tabs')).toBeNull()
    expect(kop.querySelector('button[aria-label*="ongedaan" i], button[aria-label*="opnieuw" i]')).toBeNull()
    expect(kop.textContent).not.toContain(t('app.afdrukken'))
    expect(kop.textContent).toContain(t('app.bestand'))
    noNetwork()
  })

  it('toont in de modus shared de regels voor een gedeeld toestel, nooit "Verder", en opent IndexedDB niet', async () => {
    const open = vi.spyOn(idb, 'open')
    await renderApp(SHARED)
    expect(host.querySelector('.start-rules li')!.textContent).toBe(t('start.regels.gedeeld.1'))
    expect(byText(t('start.verder'))).toBeUndefined()
    expect(open).not.toHaveBeenCalled()
  })

  it('"Nieuw plan" opent het plan', async () => {
    await renderApp()
    await click(t('start.nieuw'))
    expect(host.querySelector('.start')).toBeNull()
    expect(host.querySelector('.editor-pane')).not.toBeNull()
  })

  it('"Plan openen (bestand)" opent een .binnenzak-bestand', async () => {
    await renderApp()
    await click(t('start.openen'))
    await vi.waitFor(() => expect(host.querySelector('.start')).toBeNull())
    expect(inputValues()).toContain(examplePlan().aspects[0].title)
  })
})

describe('voorbeeld bekijken', () => {
  it('opent het voorbeeld met een melding, zonder netwerk en zonder iets te bewaren', async () => {
    await renderApp()
    await click(t('start.voorbeeld'))
    expect(host.querySelector('.start')).toBeNull()
    expect(inputValues()).toContain(t('voorbeeld.thuis.titel'))
    // De melding staat in een live region, zodat een schermlezer ze aankondigt.
    const melding = [...host.querySelectorAll('.notice')].find((n) => n.textContent?.includes(t('voorbeeld.melding')))!
    expect(melding.closest('[aria-live="polite"]')).not.toBeNull()
    // Na ruim de autosave-tijd staat er niets in de documentopslag en niets in de recente lijst.
    await new Promise((r) => setTimeout(r, 1500))
    // Alleen het migratiemerkteken (meta) en de toestelsleutel mogen er staan: geen document en geen recente verwijzing.
    const rest = withoutMeta(await recordCounts())
    expect(rest).toEqual({})
    noNetwork()
  })

  it('doet in de modus shared geen enkele IndexedDB-oproep', async () => {
    const open = vi.spyOn(idb, 'open')
    await renderApp(SHARED)
    await click(t('start.voorbeeld'))
    await new Promise((r) => setTimeout(r, 1000))
    expect(host.querySelector('.editor-pane')).not.toBeNull()
    expect(open).not.toHaveBeenCalled()
    noNetwork()
  })

  it('"Bewaren als bestand" bewaart een kopie zonder voorbeeldmarkering', async () => {
    await renderApp()
    await click(t('start.voorbeeld'))
    await act(async () => byText(t('app.bestand'))!.click())
    await act(async () => menuItem(t('app.bewarenAlsBestand')).click())
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).not.toContain(t('voorbeeld.melding'))
    expect(saved[0].toLowerCase()).not.toContain('voorbeeld')
    expect(() => openText(saved[0])).not.toThrow()
  })
})

describe('verder met je laatste plan', () => {
  it('verschijnt na het bewaren van een plan, via Bestand > Start, en is er nooit in shared', async () => {
    await renderApp()
    // Een bestand openen bewaart het plan in IndexedDB; daarna staat het in de recente lijst.
    await click(t('start.openen'))
    await vi.waitFor(() => expect(host.querySelector('.start')).toBeNull())
    await vi.waitFor(async () => expect(await recordCounts()).toHaveProperty([`${RECENT_DATABASE}/refs`]), { timeout: 3000 })
    await act(async () => byText(t('app.bestand'))!.click())
    await act(async () => menuItem(t('start.menu')).click())
    await vi.waitFor(() => expect(byText(t('start.verder'))).toBeDefined())
    expect(byText(t('start.verder'))!.textContent).toContain(examplePlan().familyMember.name)
    expect(byText(t('start.terug'))).toBeDefined()
    // De lijst wissen haalt "Verder" weg.
    await click(t('start.lijstWissen'))
    await vi.waitFor(() => expect(byText(t('start.verder'))).toBeUndefined())
  })
})

const escape = () => act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))

async function openStartMenu() {
  await act(async () => byText(t('app.bestand'))!.click())
  await act(async () => menuItem(t('start.menu')).click())
}

describe('startscherm: privacy, Escape en wisselen (#104 review)', () => {
  it('toont na "Gegevens van dit toestel wissen" geen titel meer in een open startscherm', async () => {
    await renderApp()
    await click(t('start.openen'))
    await vi.waitFor(async () => expect(await recordCounts()).toHaveProperty([`${RECENT_DATABASE}/refs`]), { timeout: 3000 })
    await openStartMenu()
    await vi.waitFor(() => expect(byText(t('start.verder'))).toBeDefined())
    const name = examplePlan().familyMember.name
    expect(host.textContent).toContain(name)
    await act(async () => byText(t('app.bestand'))!.click())
    await act(async () => menuItem(t('app.toestelWissen')).click())
    await vi.waitFor(() => expect(byText(t('start.verder'))).toBeUndefined())
    expect(host.textContent).not.toContain(name)
  })

  it('Escape sluit het startscherm, maar niet als de toets een open menu sloot', async () => {
    await renderApp()
    await click(t('start.nieuw'))
    await openStartMenu()
    expect(host.querySelector('.start')).not.toBeNull()
    await act(async () => byText(t('app.bestand'))!.click())
    expect(host.querySelector('[role="menu"]')).not.toBeNull()
    await escape()
    expect(host.querySelector('[role="menu"]')).toBeNull()
    expect(host.querySelector('.start')).not.toBeNull()
    await escape()
    expect(host.querySelector('.start')).toBeNull()
  })

  it('"Verder" vraagt geen bevestiging als het huidige plan het voorbeeld is', async () => {
    await renderApp()
    await click(t('start.openen'))
    await vi.waitFor(async () => expect(await recordCounts()).toHaveProperty([`${RECENT_DATABASE}/refs`]), { timeout: 3000 })
    await openStartMenu()
    await click(t('start.voorbeeld'))
    const confirm = vi.mocked(window.confirm)
    confirm.mockClear()
    await openStartMenu()
    await vi.waitFor(() => expect(byText(t('start.verder'))).toBeDefined())
    await click(t('start.verder'))
    await vi.waitFor(() => expect(host.querySelector('.start')).toBeNull())
    expect(confirm).not.toHaveBeenCalled()
    expect(inputValues()).toContain(examplePlan().aspects[0].title)
  })

  it('het menu "Voorbeeldplan laden" opent het voorbeeld zonder het te bewaren', async () => {
    await renderApp()
    await click(t('start.nieuw'))
    await act(async () => byText(t('app.bestand'))!.click())
    await act(async () => menuItem(t('app.voorbeeldplanLaden')).click())
    expect([...host.querySelectorAll('.notice')].some((n) => n.textContent?.includes(t('voorbeeld.melding')))).toBe(true)
    await new Promise((r) => setTimeout(r, 1500))
    const rest = withoutMeta(await recordCounts())
    expect(rest).toEqual({})
  })
})

// #106, shell.md §2.3: de launcher zet `binnenzak_open` en navigeert naar Gezinsplan. De app leest
// de sleutel één keer, verwijdert ze meteen en opent dat plan. Staat het er niet meer, dan een
// neutrale melding zonder titel of ID, met de keuze om de verwijzing te verwijderen.
describe('overdracht van de launcher (#106)', () => {
  const HANDOFF = 'binnenzak_open'
  const planFile = (name: string) => {
    const plan = examplePlan()
    plan.familyMember.name = name
    return serializePlan(plan, newDocumentMeta())
  }
  const fileHandle = (text: string) => ({
    kind: 'file',
    name: 'plan.binnenzak',
    getFile: async () => new File([text], 'plan.binnenzak', { type: 'application/json', lastModified: 1 }),
    createWritable: async () => ({ write: async () => {}, close: async () => {} }),
    queryPermission: async () => 'granted',
  })
  async function recentRefs() {
    const { createRecentStore } = await import('@binnenzak/core')
    const store = createRecentStore({ app: 'gezinsplan', mode: () => 'personal', indexedDB: idb, log: () => {} })
    const refs = await store.list()
    store.close()
    return refs
  }
  /** Een nieuw tabblad op hetzelfde toestel: modules opnieuw laden, dezelfde IndexedDB. */
  async function reload() {
    act(() => root?.unmount())
    host.remove()
    vi.resetModules()
  }

  it('opent het plan dat de launcher doorgaf, en de sleutel is daarna weg', async () => {
    vi.stubGlobal('showOpenFilePicker', vi.fn(async () => [fileHandle(planFile('Plan Anna'))]))
    await renderApp()
    await click(t('start.openen'))
    await vi.waitFor(() => expect(host.querySelector('.start')).toBeNull())
    await vi.waitFor(async () => expect(await recentRefs()).toHaveLength(1), { timeout: 3000 })
    const anna = (await recentRefs())[0].key

    await reload()
    sessionStorage.setItem(HANDOFF, JSON.stringify({ app: 'gezinsplan', key: anna }))
    await renderApp()
    await vi.waitFor(() => expect(inputValues()).toContain('Plan Anna'))
    expect(host.querySelector('.start')).toBeNull()
    expect(sessionStorage.getItem(HANDOFF)).toBeNull()
    // Geen document-ID in de URL (shell.md §2.3), en de verwijzing blijft in de lijst.
    expect(window.location.href).not.toContain(anna)
    expect((await recentRefs()).map((r) => r.key)).toEqual([anna])
    noNetwork()
  })

  it('een oudere verwijzing naar een vervangen plan: melding zonder titel, en het huidige plan blijft', async () => {
    const picker = vi.fn()
    picker.mockResolvedValueOnce([fileHandle(planFile('Plan Anna'))]).mockResolvedValueOnce([fileHandle(planFile('Plan Bert'))])
    vi.stubGlobal('showOpenFilePicker', picker)
    await renderApp()
    await click(t('start.openen'))
    await vi.waitFor(async () => expect(await recentRefs()).toHaveLength(1), { timeout: 3000 })
    await openStartMenu()
    await click(t('start.openen'))
    await vi.waitFor(() => expect(inputValues()).toContain('Plan Bert'))
    await vi.waitFor(async () => expect(await recentRefs()).toHaveLength(2), { timeout: 3000 })
    // Nieuwste eerst: Bert verving Anna in de opslag (één plan per toestel).
    const anna = (await recentRefs())[1].key

    await reload()
    sessionStorage.setItem(HANDOFF, JSON.stringify({ app: 'gezinsplan', key: anna }))
    await renderApp()
    await vi.waitFor(() => expect(host.querySelector('.start-gone')?.textContent).toBe(t('start.overdrachtWeg')))
    expect(host.querySelector('.start-gone')!.textContent).not.toContain('Anna')
    expect(host.textContent).not.toContain(anna)
    // "Terug naar je plan" brengt het huidige plan terug: er ging niets verloren.
    await click(t('start.terug'))
    await vi.waitFor(() => expect(inputValues()).toContain('Plan Bert'))
  })

  it('een plan dat er niet meer is: neutrale melding zonder titel of ID, en de knop verwijdert de verwijzing', async () => {
    const gone = '3f2c9a1e-7b4d-4c8e-9f10-2a6b5c4d3e21'
    const { createRecentStore } = await import('@binnenzak/core')
    const seed = createRecentStore({ app: 'gezinsplan', mode: () => 'personal', indexedDB: idb, log: () => {} })
    await seed.add({ kind: 'indexeddb', key: gone })
    seed.close()
    sessionStorage.setItem(HANDOFF, JSON.stringify({ app: 'gezinsplan', key: gone }))
    await renderApp()
    await vi.waitFor(() => expect(host.querySelector('.start-gone')!.textContent).toBe(t('start.overdrachtWeg')))
    expect(sessionStorage.getItem(HANDOFF)).toBeNull()
    expect(host.textContent).not.toContain(gone)
    // De verwijzing staat er nog: de gebruiker kiest (niet stil weggehaald door "Verder").
    await act(async () => {})
    expect((await recentRefs()).map((r) => r.key)).toEqual([gone])
    await click(t('start.overdrachtVerwijderen'))
    await vi.waitFor(() => expect(host.querySelector('.start-gone')!.textContent).toBe(t('start.overdrachtVerwijderd')))
    expect(await recentRefs()).toEqual([])
    expect(byText(t('start.overdrachtVerwijderen'))).toBeUndefined()
    expect(document.activeElement?.id).toBe('start-title')
    noNetwork()
  })

  it.each([
    ['een andere app', (k: string) => JSON.stringify({ app: 'netwerkkaart', key: k })],
    ['een titel in plaats van een UUID', () => JSON.stringify({ app: 'gezinsplan', key: 'Sam Peeters' })],
    ['extra velden', (k: string) => JSON.stringify({ app: 'gezinsplan', key: k, titel: 'Sam Peeters' })],
  ])('negeert %s en verwijdert de sleutel', async (_naam, raw) => {
    sessionStorage.setItem(HANDOFF, raw('3f2c9a1e-7b4d-4c8e-9f10-2a6b5c4d3e21'))
    await renderApp()
    expect(sessionStorage.getItem(HANDOFF)).toBeNull()
    expect(host.querySelector('h2.start-title')!.textContent).toBe(t('start.titel'))
    expect(host.querySelector('.start-gone')!.textContent).toBe('')
    expect(host.textContent).not.toContain('Sam Peeters')
  })

  it('in shared: geen overdracht, de sleutel is weg en IndexedDB blijft dicht', async () => {
    const open = vi.spyOn(idb, 'open')
    sessionStorage.setItem(HANDOFF, JSON.stringify({ app: 'gezinsplan', key: '3f2c9a1e-7b4d-4c8e-9f10-2a6b5c4d3e21' }))
    await renderApp(SHARED)
    expect(sessionStorage.getItem(HANDOFF)).toBeNull()
    expect(host.querySelector('.start-gone')!.textContent).toBe('')
    expect(open).not.toHaveBeenCalled()
  })
})
