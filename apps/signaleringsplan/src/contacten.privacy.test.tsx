import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RECENT_DATABASE, buildDiagnose, clearRecordedErrors, recentErrors, type DevicePolicy } from '@binnenzak/core'
import { createAppKeyring, createFileConnector, type AppKeyring } from '@binnenzak/connectors'
import { APP_ID, openEncryptedText } from './format/signaleringsplan'
import { t } from './i18n'
import App from './App'
import { safariWindow } from './test/fakeFiles'

/*
 * #181, acceptatiecriteria 3, 4 en 5, end-to-end: een contactpersoon gaat via de editor in de app,
 * wordt versleuteld en onversleuteld als bestand bewaard, en daarna wordt alles gecontroleerd wat
 * buiten de ciphertext of buiten het plan leesbaar is (ADR-0001, ADR-0012, B-16):
 * - de leesbare envelop van het versleutelde bestand (alles behalve `payload`);
 * - `history` (bij een onversleuteld bestand in klare tekst), `comments` en `lock`;
 * - de recente lijst en alle andere IndexedDB-databases van de origin;
 * - het diagnoserapport, de meldingen, de aria-labels en de console;
 * - en geen enkel netwerkverzoek.
 * De tegenproef ontsleutelt het bestand en vindt naam en nummer wél in de payload, zodat de test
 * niet groen kan worden doordat er gewoon niets bewaard is.
 */

const NAAM = 'GEHEIME-NAAM-Pietersen'
const NUMMER = '+32 000 98 76 54'
/** Ook zonder spaties of plusteken mag het nummer nergens staan. */
const NUMMER_DELEN = [NUMMER, '000 98 76 54', '+32000987654', '000987654']
const ZIN = 'vier losse woorden hier'
const POLICY: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }

let root: Root | undefined
let host: HTMLElement
let factory: IDBFactory
let keyring: AppKeyring
let consoleSpies: MockInstance[]
let netwerk: ReturnType<typeof vi.fn>

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  clearRecordedErrors()
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
  netwerk = vi.fn()
  vi.stubGlobal('fetch', netwerk)
  vi.stubGlobal('XMLHttpRequest', netwerk)
  vi.stubGlobal('WebSocket', netwerk)
  vi.stubGlobal('EventSource', netwerk)
  Object.defineProperty(navigator, 'sendBeacon', { value: netwerk, configurable: true })
  // Alles wat de app in IndexedDB zet, ook buiten de sleutelring om, komt in deze nep-opslag.
  factory = new IDBFactory()
  vi.stubGlobal('indexedDB', factory)
  keyring = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  keyring.store.close()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const knop = (tekst: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === tekst || b.getAttribute('aria-label') === tekst)
const klik = async (tekst: string) => {
  const b = knop(tekst)
  expect(b, tekst).toBeTruthy()
  await act(async () => b!.click())
}
const veld = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent === label)!.control as HTMLInputElement
async function typ(el: HTMLInputElement, waarde: string) {
  el.focus()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, waarde)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Een plan met één contactpersoon, volledig via de editor ingevuld. */
async function planMetContact(files = createFileConnector({ window: safariWindow().window })) {
  root = createRoot(host)
  await act(async () => root!.render(<App policy={POLICY} services={{ keyring, store: keyring.store, files }} />))
  await vi.waitFor(() => expect(knop(t('app.nieuwPlan'))).toBeTruthy())
  await klik(t('app.nieuwPlan'))
  await klik(t('sjabloon.leeg.titel'))
  await vi.waitFor(() => expect(host.querySelector('[data-contact-toevoegen]')).toBeTruthy())
  await act(async () => host.querySelector<HTMLButtonElement>('[data-contact-toevoegen]')!.click())
  await typ(veld(t('contacten.rol')), 'Mama')
  await typ(veld(t('contacten.persoonsnaam')), NAAM)
  await typ(veld(t('contacten.telefoon')), NUMMER)
  // Ook een ongeldig nummer passeert even: de foutmelding mag het niet herhalen.
  await typ(veld(t('contacten.telefoon')), `${NUMMER}x`)
  await act(async () => veld(t('contacten.telefoon')).blur())
  await typ(veld(t('contacten.telefoon')), NUMMER)
  await act(async () => veld(t('contacten.telefoon')).blur())
  // Verwijderen en terugzetten: ook die meldingen mogen naam en nummer niet noemen.
  await klik(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`)
  await klik(t('contacten.terugzetten'))
}

/** Alles in elke nep-IndexedDB-database, als tekst (ook ArrayBuffers), en welke databases er zijn. */
async function dumpDatabases(): Promise<{ namen: string[]; tekst: string }> {
  const parts: string[] = []
  const decode = (v: unknown): unknown => {
    if (v instanceof ArrayBuffer) return new TextDecoder('latin1').decode(v)
    if (ArrayBuffer.isView(v)) return new TextDecoder('latin1').decode(v as Uint8Array)
    if (Array.isArray(v)) return v.map(decode)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]))
    return v
  }
  const namen = (await factory.databases()).map((d) => d.name!)
  for (const name of namen) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = factory.open(name)
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    for (const storeName of [...db.objectStoreNames]) {
      const all = await new Promise<unknown[]>((resolve, reject) => {
        const r = db.transaction(storeName).objectStore(storeName).getAll()
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
      parts.push(JSON.stringify(decode(all)))
    }
    db.close()
  }
  return { namen, tekst: parts.join('\n') }
}

function expectZonderContact(tekst: string, waar: string) {
  expect(tekst, `${waar} bevat de naam`).not.toContain(NAAM)
  expect(tekst, `${waar} bevat 'Pietersen'`).not.toContain('Pietersen')
  for (const deel of NUMMER_DELEN) expect(tekst, `${waar} bevat het nummer`).not.toContain(deel)
}

/** Wat buiten het plan zichtbaar of opgeslagen is, behalve de bestanden zelf. */
async function expectNergensBuitenHetPlan() {
  const meldingen = [...document.querySelectorAll('.notices, [role="alert"], [role="status"], dialog')].map((e) => e.textContent ?? '').join('\n')
  expectZonderContact(meldingen, 'een melding of foutmelding')
  const labels = [...document.querySelectorAll('[aria-label], [title]')].map((e) => `${e.getAttribute('aria-label')} ${e.getAttribute('title')}`).join('\n')
  expectZonderContact(labels, 'een aria-label of title')
  expectZonderContact(document.title, 'de titel van het tabblad')
  const log = consoleSpies.flatMap((s) => s.mock.calls.flat().map((a) => (a instanceof Error ? `${a.name} ${a.message} ${a.stack}` : String(a)))).join('\n')
  expectZonderContact(log, 'de console')

  // Het diagnoserapport bouwt op de foutcodes die de app vastlegde (B-16).
  const rapport = buildDiagnose({
    appName: 'binnenzak',
    version: '0.1.0',
    build: 'abcdef0',
    userAgent: navigator.userAgent,
    connector: 'indexeddb+bestand',
    license: { kind: 'gratis' },
    deviceMode: 'personal',
    prf: null,
    fileSystemAccess: false,
    errors: recentErrors(),
  })
  expectZonderContact(rapport, 'het diagnoserapport')
  expectZonderContact(JSON.stringify(recentErrors()), 'de vastgelegde foutcodes')

  // Lokaal: de recente lijst (klare tekst, B-30) en elke andere database, ook het versleutelde plan.
  await act(async () => new Promise((r) => setTimeout(r, 50)))
  const { namen, tekst } = await dumpDatabases()
  expect(namen.length).toBeGreaterThan(0)
  expectZonderContact(tekst, 'IndexedDB')
  if (namen.includes(RECENT_DATABASE)) expect(tekst).not.toContain('"title"')
  for (const opslag of [localStorage, sessionStorage]) {
    expectZonderContact(Object.keys(opslag).map((k) => `${k}=${opslag.getItem(k)}`).join('\n'), 'Web Storage')
  }

  expect(netwerk).not.toHaveBeenCalled()
}

describe('contactpersonen na bewaren (#181, ADR-0012, B-16)', () => {
  it('versleuteld: naam en nummer staan enkel in de ciphertext, niet in de leesbare envelop', async () => {
    const fake = safariWindow()
    await planMetContact(createFileConnector({ window: fake.window }))
    await klik(t('app.bewarenVersleuteld'))
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull())
    const zinnen = host.querySelectorAll<HTMLInputElement>('dialog input[type="password"]')
    expect(zinnen.length).toBeGreaterThanOrEqual(1)
    for (const input of zinnen) await typ(input, ZIN)
    await act(async () => host.querySelector<HTMLFormElement>('dialog form')!.requestSubmit())
    await vi.waitFor(() => expect(knop(t('versleuteling.passphraseSave'))).toBeTruthy(), { timeout: 20_000 })
    await klik(t('versleuteling.passphraseSave'))
    await vi.waitFor(() => expect(fake.downloads).toHaveLength(1))

    const tekst = await fake.downloads[0]!.blob.text()
    // Het hele bestand, ciphertext inbegrepen, bevat naam en nummer niet leesbaar.
    expectZonderContact(tekst, 'het versleutelde bestand')
    const { payload, ...envelop } = JSON.parse(tekst) as Record<string, unknown>
    expect(typeof payload).toBe('string')
    // De leesbare envelop: geen naam, geen nummer, geen veldnaam van een contactpersoon.
    const leesbaar = JSON.stringify(envelop)
    expectZonderContact(leesbaar, 'de leesbare envelop')
    for (const veldnaam of ['"contacten"', '"telefoon"', '"rol"', '"naam"', '"wanneer"', 'Mama']) expect(leesbaar).not.toContain(veldnaam)
    expect(envelop.history ?? []).toEqual([])
    expect(envelop.comments ?? []).toEqual([])
    expect(envelop.lock ?? null).toBeNull()
    expect(fake.downloads[0]!.name).not.toContain('Pietersen')

    // Tegenproef: ontsleuteld staan naam en nummer er wel, dus ze zitten in de ciphertext.
    const geopend = await openEncryptedText(tekst, ZIN)
    expect(geopend.plan.contacten).toEqual([expect.objectContaining({ rol: 'Mama', naam: NAAM, telefoon: NUMMER })])

    await expectNergensBuitenHetPlan()
  }, 60_000)

  it('onversleuteld: de geschiedenis, de envelop en de bestandsnaam bevatten naam en nummer niet', async () => {
    const fake = safariWindow()
    await planMetContact(createFileConnector({ window: fake.window }))
    await klik(t('app.bewarenAlsBestand'))
    await vi.waitFor(() => expect(fake.downloads).toHaveLength(1))

    const tekst = await fake.downloads[0]!.blob.text()
    const { payload, ...envelop } = JSON.parse(tekst) as Record<string, unknown>
    // Klare tekst: de payload bevat ze wel (tegenproef), al het andere niet.
    expect(JSON.stringify(payload)).toContain(NAAM)
    expect(JSON.stringify(payload)).toContain(NUMMER)
    expectZonderContact(JSON.stringify(envelop), 'de envelop buiten de payload')
    for (const regel of (envelop.history ?? []) as unknown[]) expectZonderContact(JSON.stringify(regel), 'een geschiedenisregel')
    expect(fake.downloads[0]!.name).not.toContain('Pietersen')

    await expectNergensBuitenHetPlan()
  })
})
