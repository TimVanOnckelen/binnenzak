import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { READ_MAX_BYTES, type DevicePolicy } from '@binnenzak/core'
import { createAppKeyring, createFileConnector, createMemoryConnector, type AppKeyring, type LocalStore } from '@binnenzak/connectors'
import { fixture } from '../../../packages/core/src/testkit'
import { APP_ID } from './format/signaleringsplan'
import { t } from './i18n'
import App from './App'
import { createPlanSession } from './usePlan'
import { chromeWindow, safariWindow } from './test/fakeFiles'

/*
 * #177, bouwplan test 2 (spec signaleringsplan.md §9, §11.2 punt 6; ADR-0001, B-16): een
 * foutmelding bij openen of bewaren bevat nooit een naam, een e-mailadres of inhoud uit het plan.
 * Gecontroleerd op wat de gebruiker ziet (meldingen, role=alert, role=status) en op elk
 * console-bericht, met fictieve markeringen in elk veld dat inhoud draagt.
 */

const MARKER = 'MARKER-naam-Geheim-Kind'
const EMAIL = 'jan.janssens@voorbeeld.test'
const ACHTERNAAM = 'Janssensmarker'
const VERBODEN = [MARKER, EMAIL, ACHTERNAAM, 'MARKEER']
const ZIN = 'vier losse woorden hier'

type Obj = Record<string, unknown>

/** Een fixture met markeringen in de kop, een contact, een item en een onbekend envelopveld. */
function metMarkeringen(text: string): string {
  const env = JSON.parse(text) as Obj
  const p = env.payload as Obj | undefined
  if (p && typeof p === 'object') {
    if (p.kop && typeof p.kop === 'object') Object.assign(p.kop as Obj, { voornaam: MARKER, achternaam: ACHTERNAAM })
    if (Array.isArray(p.contacten) && p.contacten[0]) Object.assign(p.contacten[0] as Obj, { naam: EMAIL })
    const f = Array.isArray(p.fasen) ? (p.fasen[0] as Obj | undefined) : undefined
    if (f && Array.isArray(f.signalen) && f.signalen[0]) Object.assign(f.signalen[0] as Obj, { html: `<p>${MARKER}</p>` })
  }
  return JSON.stringify({ ...env, notitie: `${MARKER} ${EMAIL}` }, null, 2)
}

let root: Root | undefined
let host: HTMLElement
let consoleSpies: MockInstance[]

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
  vi.stubGlobal('confirm', vi.fn(() => true))
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const POLICY: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }

async function render(services: { store: LocalStore; files: ReturnType<typeof createFileConnector>; keyring?: AppKeyring }) {
  root = createRoot(host)
  await act(async () => root!.render(<App policy={POLICY} services={services} />))
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const click = async (text: string) => {
  const b = button(text)
  expect(b, text).toBeTruthy()
  await act(async () => b!.click())
}

/** Wat de gebruiker als melding ziet: de meldingenzone en elke live-regio. */
const meldingen = () =>
  [...document.querySelectorAll('.notices, [role="alert"], [role="status"], dialog')].map((e) => e.textContent ?? '').join('\n')

/** Alle argumenten van elke console-aanroep, als tekst. */
const consoleTekst = () => consoleSpies.flatMap((s) => s.mock.calls.flat().map((a) => (a instanceof Error ? `${a.name} ${a.message} ${a.stack}` : String(a)))).join('\n')

function expectGeenInhoud() {
  const zichtbaar = meldingen()
  const log = consoleTekst()
  for (const v of VERBODEN) {
    expect(zichtbaar, `melding bevat ${v}`).not.toContain(v)
    expect(log, `log bevat ${v}`).not.toContain(v)
  }
  expect(log).not.toMatch(/@/)
}

describe('openen: elke FormatError-code van §9', () => {
  const gevallen: [string, string, () => string][] = [
    ['andere-app', 'formaat.andereApp', () => metMarkeringen(fixture('signaleringsplan/andere-app/gezinsplan.binnenzak').text)],
    ['ongeldig (schema)', 'formaat.ongeldig', () => metMarkeringen(fixture('signaleringsplan/ongeldig/telefoon-javascript.binnenzak').text)],
    ['ongeldig (dubbele id)', 'formaat.ongeldig', () => metMarkeringen(fixture('signaleringsplan/ongeldig/dubbele-id.binnenzak').text)],
    ['ongeldig (__proto__)', 'formaat.ongeldig', () => fixture('signaleringsplan/ongeldig/proto-sleutels.binnenzak').text],
    ['geen-json', 'formaat.geenBinnenzak', () => `{"payload": {"kop": {"voornaam": "${MARKER}", "email": "${EMAIL}"`],
    ['geen-envelop', 'formaat.geenBinnenzak', () => JSON.stringify({ voornaam: MARKER, email: EMAIL })],
    ['nieuwere-envelop', 'formaat.nieuwereEnvelop', () => JSON.stringify({ ...JSON.parse(metMarkeringen(fixture('signaleringsplan/geldig/volledig.binnenzak').text)), formatVersion: 2 })],
  ]

  it.each(gevallen)('%s: de vaste tekst, zonder naam, e-mailadres of inhoud', async (_naam, sleutel, tekst) => {
    const fake = safariWindow()
    await render({ store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    fake.choose(tekst(), `${MARKER}.binnenzak`)
    await click(t('app.openen'))
    await vi.waitFor(() => expect(meldingen()).toContain(t(sleutel)))
    expectGeenInhoud()
    // Geen plan geopend: dan mag nergens op de pagina iets uit het bestand staan.
    for (const v of VERBODEN) expect(host.textContent).not.toContain(v)
  })

  it('te-groot (boven 30 MB): geweigerd vóór het inlezen', async () => {
    const fake = safariWindow()
    await render({ store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    fake.choose(metMarkeringen(fixture('signaleringsplan/geldig/volledig.binnenzak').text), `${MARKER}.binnenzak`, READ_MAX_BYTES + 1)
    await click(t('app.openen'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('formaat.teGroot')))
    expectGeenInhoud()
  })

  it('nieuwere-payload: alleen-lezen, met de vaste melding', async () => {
    const fake = safariWindow()
    await render({ store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    fake.choose(metMarkeringen(fixture('signaleringsplan/toekomst/schema-2.binnenzak').text))
    await click(t('app.openen'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('app.alleenLezen')))
    expectGeenInhoud()
    expect(button(t('app.bewarenAlsBestand'))).toBeUndefined()
  })
})

describe('openen met een wachtwoordzin', () => {
  it('een verkeerde zin: de vaste tekst in de dialoog, zonder de zin of inhoud', async () => {
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    // Een versleuteld bestand met markeringen, gemaakt zoals de app het maakt.
    const maker = createPlanSession({ store: createMemoryConnector(), files, newPlanTexts: { fasen: [{ naam: 'Groen', omschrijving: 'Rustig' }] } })
    fake.choose(metMarkeringen(fixture('signaleringsplan/geldig/volledig.binnenzak').text))
    await maker.openFile()
    await maker.saveToFile({ passphrase: ZIN })
    const versleuteld = await fake.downloads[0].blob.text()

    await render({ store: createMemoryConnector(), files })
    fake.choose(versleuteld, `${MARKER}.binnenzak`)
    await click(t('app.openen'))
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull())
    const input = host.querySelector<HTMLInputElement>('dialog input[type="password"]')!
    const fout = `fout ${MARKER} ${EMAIL}`
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, fout)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => host.querySelector<HTMLFormElement>('dialog form')!.requestSubmit())
    await vi.waitFor(() => expect(host.querySelector('dialog [role="alert"]')?.textContent).toBe(t('versleuteling.fout.verkeerdeZin')), { timeout: 5000 })
    // Het veld is leeggemaakt; de zin staat nergens in de pagina of de log.
    expect(input.value).toBe('')
    expect(host.innerHTML).not.toContain(fout)
    expectGeenInhoud()
    expect(consoleTekst()).not.toContain('fout ')
  })
})

describe('bewaren', () => {
  it('een conflict met een ander tabblad (twee persistence-instanties): vaste tekst, niets overschreven', async () => {
    const store = createMemoryConnector()
    const files = createFileConnector({ window: safariWindow().window })
    await render({ store, files })
    // Een "ander tabblad" bewaart intussen zijn eigen plan met markeringen.
    const ander = createPlanSession({ store, files, newPlanTexts: { fasen: [{ naam: MARKER, omschrijving: EMAIL }] } })
    const plan = ander.newPlan()
    ander.update({ ...plan.plan, kop: { ...plan.plan.kop, voornaam: MARKER } })
    await ander.flush()
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.leeg.titel'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('opslag.conflict')))
    expectGeenInhoud()
    // Het plan van het andere tabblad staat er nog.
    expect((await createPlanSession({ store, files, newPlanTexts: { fasen: [] } }).start())?.plan.kop.voornaam).toBe(MARKER)
  })

  it('een verdwenen bestand (NotFoundError): vaste tekst en "Bewaar als nieuw bestand", zonder de bestandsnaam', async () => {
    const fake = chromeWindow()
    await render({ store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    fake.choose(metMarkeringen(fixture('signaleringsplan/geldig/volledig.binnenzak').text), `${MARKER}-${EMAIL}.binnenzak`)
    await click(t('app.openen'))
    await vi.waitFor(() => expect(button(t('app.bewarenAlsBestand'))).toBeTruthy())
    fake.gone()
    await click(t('app.bewarenAlsBestand'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('bestand.weg')))
    expect(button(t('bestand.bewaarAlsNieuw'))).toBeTruthy()
    expectGeenInhoud()
  })

  it('een plan uit een versleuteld bestand vraagt eerst opnieuw te versleutelen (geen stille klare kopie)', async () => {
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    const maker = createPlanSession({ store: createMemoryConnector(), files, newPlanTexts: { fasen: [{ naam: 'Groen', omschrijving: 'Rustig' }] } })
    maker.newPlan()
    await maker.saveToFile({ passphrase: ZIN })
    const versleuteld = await fake.downloads[0].blob.text()
    const store = createMemoryConnector()
    const opener = createPlanSession({ store, files, newPlanTexts: { fasen: [] } })
    fake.choose(versleuteld)
    await opener.openFile()
    await opener.openWithPassphrase(ZIN)
    await opener.flush()

    await render({ store, files })
    await vi.waitFor(() => expect(button(t('app.bewarenAlsBestand'))).toBeTruthy())
    const n = fake.downloads.length
    await click(t('app.bewarenAlsBestand'))
    await vi.waitFor(() => expect(host.querySelector('dialog')?.textContent).toContain(t('versleuteling.passphraseReopened')))
    expect(fake.downloads).toHaveLength(n)
  })
})

describe('starten met de toestelsleutel (personal)', () => {
  it('het plan van dit toestel opent na herladen, in een nieuwe app met een nieuwe sleutelring', async () => {
    const factory = new IDBFactory()
    const files = createFileConnector({ window: safariWindow().window })
    const k1 = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
    await render({ store: k1.store, files, keyring: k1 })
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.leeg.titel'))
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe(t('app.naamloos')))
    await vi.waitFor(() => expect(host.querySelector('.storage-badge')?.textContent).toContain(t('opslag.bewaard')))
    act(() => root!.unmount())
    k1.store.close()

    const k2 = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
    await render({ store: k2.store, files, keyring: k2 })
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe(t('app.naamloos')))
    expect(host.querySelectorAll('[data-fase-rij]')).toHaveLength(3)
    // Sluiten en het bewaarde plan weer openen.
    await click(t('app.sluiten'))
    await vi.waitFor(() => expect(host.querySelector('#start-title')).not.toBeNull())
    await click(t('app.bewaardPlanOpenen'))
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    k2.store.close()
  })
})
