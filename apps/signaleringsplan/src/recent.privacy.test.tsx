import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RECENT_DATABASE, type DevicePolicy } from '@binnenzak/core'
import { appDatabases, createAppKeyring, createFileConnector, createMemoryConnector, type AppKeyring, type LocalStore } from '@binnenzak/connectors'
import { fixture } from '../../../packages/core/src/testkit'
import { APP_ID } from './format/signaleringsplan'
import { t } from './i18n'
import App from './App'
import { chromeWindow } from './test/fakeFiles'
import { ALLE_MARKERINGEN, M } from './test/markeerplan'

/*
 * #178, acceptatiecriterium 4 (spec §5.1, startscherm.md §4.1 en §12 test 12, B-30, ADR-0015):
 * de recente lijst bewaart geen titel, bestandsnaam of inhoud. We lezen de ruwe records van
 * `binnenzak-recent` rechtstreeks uit IndexedDB, na een nieuw plan, bewaren en een ander plan openen.
 */

let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  vi.stubGlobal('confirm', vi.fn(() => true))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const startsWith = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text))
const veld = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))?.control as HTMLInputElement | undefined
/** De velden van de plankop staan in een dialoog (#222): die opent hier als het veld er nog niet is. */
const input = (label: string) => {
  if (!veld(label)) act(() => host.querySelector<HTMLButtonElement>('button.plan-kop-knop')?.click())
  return veld(label) as HTMLInputElement
}
const typ = (el: HTMLInputElement, waarde: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, waarde)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })

async function render(mode: DevicePolicy['mode'], services: { store: LocalStore; keyring?: AppKeyring; indexedDB: IDBFactory; fake: ReturnType<typeof chromeWindow> }) {
  const policy: DevicePolicy = { mode, idleTimeoutMs: 15 * 60_000, source: mode === 'shared' ? 'organisatie-config' : 'default' }
  root = createRoot(host)
  await act(async () =>
    root!.render(
      <App
        policy={policy}
        services={{ store: services.store, keyring: services.keyring, files: createFileConnector({ window: services.fake.window }), indexedDB: services.indexedDB }}
      />,
    ),
  )
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
}

/** De ruwe records van `binnenzak-recent`, of null als de database niet bestaat. */
async function rawRecent(factory: IDBFactory): Promise<Record<string, unknown>[] | null> {
  if (!(await factory.databases()).some((d) => d.name === RECENT_DATABASE)) return null
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = factory.open(RECENT_DATABASE)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const r = db.transaction('refs').objectStore('refs').getAll()
      r.onsuccess = () => resolve(r.result as Record<string, unknown>[])
      r.onerror = () => reject(r.error)
    })
  } finally {
    db.close()
  }
}

const settle = () => act(async () => new Promise((r) => setTimeout(r, 50)))

describe('recente documenten bevatten geen titel, bestandsnaam of inhoud', () => {
  it('na een nieuw plan, bewaren en een ander plan openen: alleen id, v, app, kind, key en at', async () => {
    const factory = new IDBFactory()
    const keyring = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
    const fake = chromeWindow()
    await render('personal', { store: keyring.store, keyring, indexedDB: factory, fake })

    await act(async () => button(t('app.nieuwPlan'))!.click())

    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    typ(input(t('editor.voornaam')), M.voornaam)
    typ(input(t('editor.achternaam')), M.achternaam)
    await vi.waitFor(() => expect(host.querySelector('.storage-badge')?.textContent).toContain(t('opslag.bewaard')))
    await act(async () => button(t('app.bewarenAlsBestand'))!.click())
    await vi.waitFor(() => expect(document.querySelector('.notices')?.textContent).toContain(t('app.bewaard')))
    const eerste = (await rawRecent(factory)) ?? []
    expect(eerste).toHaveLength(1)

    // Een ander plan openen, met een markeertekst in de bestandsnaam.
    fake.choose(fixture('signaleringsplan/geldig/volledig.binnenzak').text, `${M.voornaam}-signaleringsplan.binnenzak`)
    await act(async () => button(t('app.openen'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe('Robin'))
    await vi.waitFor(async () => expect(((await rawRecent(factory)) ?? []).length).toBe(2))
    await settle()

    const records = (await rawRecent(factory))!
    for (const r of records) {
      expect(Object.keys(r).sort()).toEqual(['app', 'at', 'id', 'key', 'kind', 'v'])
      expect(r.app).toBe('signaleringsplan')
      expect(r.kind).toBe('indexeddb')
    }
    const tekst = JSON.stringify(records)
    for (const m of [...ALLE_MARKERINGEN, 'Robin', 'Fictief', '.binnenzak', 'signaleringsplan-', 'gekozen']) expect(tekst).not.toContain(m)

    // Geen nieuwe database buiten die van deze app (het plan, de sleutel en de recente lijst).
    const namen = (await factory.databases()).map((d) => d.name)
    for (const naam of namen) expect(appDatabases(APP_ID)).toContain(naam)
    // En de titel staat niet in de tabtitel.
    expect(document.title).not.toContain('Robin')
    keyring.store.close()
  })

  it('"Verder" toont de voornaam alleen als tekst in de knop, gelezen uit het plan zelf', async () => {
    const factory = new IDBFactory()
    const fake = chromeWindow()
    await render('personal', { store: createMemoryConnector(), indexedDB: factory, fake })
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    typ(input(t('editor.voornaam')), M.voornaam)
    await vi.waitFor(async () => expect(((await rawRecent(factory)) ?? []).length).toBe(1))
    await act(async () => button(t('app.sluiten'))!.click())
    await vi.waitFor(() => expect(startsWith(t('start.verder'))).toBeTruthy())
    const verder = startsWith(t('start.verder'))!
    expect(verder.textContent).toContain(M.voornaam)
    expect(verder.getAttribute('title')).toBeNull()
    expect(verder.getAttribute('aria-describedby')).toBeNull()
    expect(document.title).not.toContain(M.voornaam)
    // De knop "Plan van dit toestel openen" is overbodig naast "Verder".
    expect(button(t('app.bewaardPlanOpenen'))).toBeUndefined()
    expect(JSON.stringify(await rawRecent(factory))).not.toContain(M.voornaam)

    await act(async () => verder.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe(M.voornaam))
  })

  it('in de modus shared bestaat binnenzak-recent niet en is er geen "Verder"', async () => {
    const factory = new IDBFactory()
    const fake = chromeWindow()
    await render('shared', { store: createMemoryConnector(), indexedDB: factory, fake })
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    typ(input(t('editor.voornaam')), M.voornaam)
    await settle()
    await act(async () => button(t('app.sluiten'))!.click())
    await settle()
    expect(await rawRecent(factory)).toBeNull()
    expect(await factory.databases()).toEqual([])
    expect(startsWith(t('start.verder'))).toBeUndefined()
    // Geen titel in de DOM op een gedeeld toestel.
    expect(host.textContent).not.toContain(M.voornaam)
  })

  it('het voorbeeld geeft geen record en wordt niet bewaard, ook niet na bewerken en ongedaan maken', async () => {
    const factory = new IDBFactory()
    const keyring = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
    const fake = chromeWindow()
    await render('personal', { store: keyring.store, keyring, indexedDB: factory, fake })
    await act(async () => button(t('start.voorbeeld'))!.click())
    await vi.waitFor(() => expect(host.querySelector('.voorbeeld-balk')?.textContent).toBe(t('voorbeeld.melding')))
    typ(input(t('editor.voornaam')), M.voornaam)
    await act(async () => button(t('app.ongedaanMaken'))!.click())
    await act(async () => button(t('app.opnieuw'))!.click())
    // Geen knoppen om het voorbeeld als bestand te bewaren.
    expect(button(t('app.bewarenAlsBestand'))).toBeUndefined()
    expect(button(t('app.bewarenVersleuteld'))).toBeUndefined()
    await settle()
    await act(async () => button(t('app.sluiten'))!.click())
    await settle()
    expect((await rawRecent(factory)) ?? []).toEqual([])
    expect(await keyring.store.list()).toEqual([])
    expect(localStorage.length).toBe(0)
    keyring.store.close()
  })
})
