import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ORIGIN_DATABASES, type DevicePolicy } from '@binnenzak/core'
import { createFileConnector } from '@binnenzak/connectors'
import { watchIndexedDb } from '../../../../packages/core/src/testkit'
import { t } from '../i18n'
import { chromeWindow } from '../test/fakeFiles'
import type { AppServices } from '../App'
import { IDB_DATABASES, LOCAL_STORAGE_KEYS, SESSION_STORAGE_KEYS } from '../storage'
import { inventoryNames, signaleringsplanStorage } from './infoStorage'

/*
 * #188, acceptatiecriterium 5: elke opslagsleutel van de app staat in het technische overzicht en
 * wordt meegewist bij "Alles wissen". Drie controles samen, want elk alleen kan iets missen:
 * (b) een statische scan van de broncode, (c) een dynamische controle met gespiede opslag, en
 * (d) het wissen zelf. Samen een sterke aanwijzing, geen bewijs (zie de PR).
 */

const inventaris = () => new Set(inventoryNames(signaleringsplanStorage()))

describe('(a) signaleringsplanStorage', () => {
  it('gooit voor een naam zonder doel en bewaartermijn', () => {
    expect(() => signaleringsplanStorage(['binnenzak-onbekend'])).toThrow(TypeError)
    expect(() => signaleringsplanStorage(IDB_DATABASES, ['signaleringsplan_nieuw'])).toThrow(TypeError)
    expect(() => signaleringsplanStorage(IDB_DATABASES, LOCAL_STORAGE_KEYS, ['binnenzak_nieuw'])).toThrow(TypeError)
    // Ook geen naam die toevallig een eigenschap van een object is.
    expect(() => signaleringsplanStorage(['toString'])).toThrow(TypeError)
  })

  it('geeft elke rij een doel, een termijn en wat er op een gedeeld toestel mee gebeurt', () => {
    const s = signaleringsplanStorage()
    for (const e of [...s.databases, ...s.localKeys, ...s.sessionKeys]) {
      expect(e.purpose.length, e.name).toBeGreaterThan(10)
      expect(e.duration.length, e.name).toBeGreaterThan(3)
      expect(e.shared.length, e.name).toBeGreaterThan(3)
    }
    expect(s.databases.map((e) => e.name)).toEqual([...IDB_DATABASES])
    expect(s.localKeys.map((e) => e.name)).toEqual([...LOCAL_STORAGE_KEYS])
    expect(s.sessionKeys.map((e) => e.name)).toEqual([...SESSION_STORAGE_KEYS])
  })

  it('de namen zijn letterlijk vastgelegd (een stille hernoeming vindt de gegevens niet meer terug)', () => {
    expect([...IDB_DATABASES].sort()).toEqual(['binnenzak-recent', 'binnenzak-signaleringsplan', 'binnenzak-signaleringsplan-sleutels'])
    expect([...LOCAL_STORAGE_KEYS]).toEqual(['signaleringsplan_backup_since', 'binnenzak_license_token'])
    expect([...SESSION_STORAGE_KEYS].sort()).toEqual(['binnenzak_device_shared', 'binnenzak_signaleringsplan_passkey_uit'])
  })
})

describe('(b) statische scan van de bron', () => {
  const app = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../test/**'], {
    query: '?raw',
    import: 'default',
    eager: true,
  })
  const pakketten = import.meta.glob<string>(
    [
      '../../../../packages/{core,connectors,ui,export,richtext,license}/src/**/*.{ts,tsx}',
      '!../../../../packages/**/*.test.{ts,tsx}',
      '!../../../../packages/**/*testkit*',
    ],
    { query: '?raw', import: 'default', eager: true },
  )
  const appCode = Object.values(app).join('\n')
  const OPSLAGNAAM = /['"`]((?:binnenzak|signaleringsplan)[_-][\w.-]*)['"`]/g
  /** Voorgestelde bestandsnamen (spec §5.4) zijn geen opslag in de browser. */
  const isBestandsnaam = (n: string) => /\.(binnenzak|docx|pdf)$/.test(n)

  /** Alle constanten uit de pakketten met een waarde die op een opslagnaam lijkt, ook in een object (SETTING_KEYS). */
  const constanten = new Map<string, string>()
  for (const code of Object.values(pakketten)) {
    for (const m of code.matchAll(/export const (\w+)\s*(?::[^=]+)?=\s*'((?:binnenzak|signaleringsplan)[_-][\w.-]*)'/g)) constanten.set(m[1]!, m[2]!)
    for (const m of code.matchAll(/export const (\w+)\s*(?::[^=]+)?=\s*\{([^}]*)\}/g)) {
      for (const v of m[2]!.matchAll(/(\w+)\s*:\s*'((?:binnenzak|signaleringsplan)[_-][\w.-]*)'/g)) constanten.set(`${m[1]}.${v[1]}`, v[2]!)
    }
  }

  it('vindt de bronnen (anders bewijst de scan niets)', () => {
    expect(Object.keys(app).length).toBeGreaterThan(20)
    expect(Object.keys(pakketten).length).toBeGreaterThan(20)
    expect(constanten.get('LICENSE_SHARED_KEY')).toBe('binnenzak_device_shared')
  })

  it('elke letterlijke opslagnaam in de app staat in de inventaris', () => {
    const inv = inventaris()
    const gevonden = [...appCode.matchAll(OPSLAGNAAM)].map((m) => m[1]!).filter((n) => !isBestandsnaam(n))
    expect(gevonden.length).toBeGreaterThan(0)
    expect(gevonden.filter((n) => !inv.has(n))).toEqual([])
  })

  it('elke opslagconstante uit core, connectors of ui die de app gebruikt, staat in de inventaris', () => {
    const inv = inventaris()
    const gebruikt = [...constanten].filter(([naam]) => {
      const kort = naam.split('.')[0]!
      return new RegExp(`\\b${kort}\\b`).test(appCode)
    })
    expect(gebruikt.map(([, v]) => v)).toContain('binnenzak_device_shared')
    expect(gebruikt.filter(([, v]) => !inv.has(v))).toEqual([])
  })

  it('de licentiesleutel staat in de inventaris, ook al noemt de app de constante zelf niet (gebruik via ui)', () => {
    const uiCode = Object.entries(pakketten).filter(([p]) => p.includes('/packages/ui/')).map(([, c]) => c).join('\n')
    expect(constanten.get('LICENSE_TOKEN_KEY')).toBe('binnenzak_license_token')
    expect(uiCode).toMatch(/createLicenseCache/)
    expect(appCode).toMatch(/useOrganisationLicense|createAppLicenseSession/)
    expect(inventaris().has('binnenzak_license_token')).toBe(true)
  })

  it('elk argument van getItem, setItem, removeItem en indexedDB.open in de app is een bekende naam', () => {
    const inv = inventaris()
    // Alleen methode-aanroepen (`.setItem(`): planEdit.ts heeft eigen functies die toevallig zo heten.
    const args = [
      ...appCode.matchAll(/(?:\?\.|\.)(?:getItem|setItem|removeItem)\(\s*([^,)]+)/g),
      ...appCode.matchAll(/indexedDB\s*\??\.\s*open\(\s*([^,)]+)/g),
    ].map((m) => m[1]!.trim())
    const onbekend = args.filter((a) => {
      const letterlijk = /^['"`](.*)['"`]$/.exec(a)
      if (letterlijk) return !inv.has(letterlijk[1]!)
      const waarde = constanten.get(a)
      return waarde === undefined || !inv.has(waarde)
    })
    expect(onbekend).toEqual([])
  })
})

describe('(c2) licentietoken: organisatie schrijft de sleutel, shared niet', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('organisatie: de geschreven sleutel staat in de inventaris (het wissen dekt (d))', async () => {
    const { generateTestKey, signTestToken, jwksOf, validClaims, T0 } = await import('../../../../packages/license/src/testkit')
    const { createLicenseCache, createLicenseSession, parseJwks } = await import('@binnenzak/license')
    const geschreven: string[] = []
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      geschreven.push(k)
      setItem.call(this, k, v)
    })
    const key = await generateTestKey('test-220')
    const token = await signTestToken(validClaims({ apps: ['signaleringsplan'] }), key)
    // Dezelfde bouwsteen als createAppLicenseSession in ui (createLicenseCache op localStorage);
    // die laatste haalt de token bij de echte API en laat zich niet injecteren.
    const session = createLicenseSession({
      app: 'signaleringsplan',
      cache: createLicenseCache(localStorage),
      fetchToken: () => Promise.resolve(token),
      jwks: parseJwks(jwksOf(key)),
      now: () => (T0 + 3600) * 1000,
    })
    await session.start()
    await session.refresh()
    expect(geschreven).toContain('binnenzak_license_token')
    const inv = inventaris()
    expect([...new Set(geschreven)].filter((k) => !inv.has(k))).toEqual([])
    expect(Object.keys(localStorage).filter((k) => !inv.has(k))).toEqual([])
  })

  // Een geldige, ondertekende token met de testsleutel: de ui-sessie vertrouwt de echte sleutels,
  // dus de test zet de testsleutel en een vaste klok in de licentiesessie en laat de rest echt lopen.
  async function sessieMetEchteToken(shared: boolean) {
    const { generateTestKey, signTestToken, jwksOf, validClaims, T0 } = await import('../../../../packages/license/src/testkit')
    const key = await generateTestKey('test-220-shared')
    const token = await signTestToken(validClaims({ apps: ['signaleringsplan'] }), key)
    vi.resetModules()
    vi.doMock('@binnenzak/license', async (orig) => {
      const echt = await orig<typeof import('@binnenzak/license')>()
      return {
        ...echt,
        createLicenseSession: (o: Parameters<typeof echt.createLicenseSession>[0]) =>
          echt.createLicenseSession({ ...o, jwks: echt.parseJwks(jwksOf(key)), now: () => (T0 + 3600) * 1000 }),
      }
    })
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ token }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
    const { createAppLicenseSession } = await import('../license')
    const session = createAppLicenseSession({ getSsoToken: () => Promise.resolve('sso-token'), shared })
    await session.start()
    await session.refresh()
    return session
  }

  afterEach(() => {
    vi.doUnmock('@binnenzak/license')
    vi.resetModules()
  })

  it('shared: de token komt nooit in localStorage (licentietoken §9), terwijl de sessie hem wel krijgt', async () => {
    const geschreven: string[] = []
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      geschreven.push(k)
      setItem.call(this, k, v)
    })
    const session = await sessieMetEchteToken(true)
    // Bewijs dat de sessie echt een geldige token kreeg, anders bewijst de rest niets.
    expect(session.snapshot().status.state).toBe('active')
    expect(geschreven).not.toContain('binnenzak_license_token')
    expect(localStorage.getItem('binnenzak_license_token')).toBeNull()
    expect(Object.keys(localStorage)).toEqual([])
  })

  it('controle van de test: in personal komt dezelfde token wel in localStorage', async () => {
    const session = await sessieMetEchteToken(false)
    expect(session.snapshot().status.state).toBe('active')
    expect(localStorage.getItem('binnenzak_license_token')).not.toBeNull()
  })
})

/*
 * (c) en (d): de app in `personal`, met gespiede opslag. Wat de app schrijft of opent, moet in de
 * inventaris staan; na "Alles wissen" is alles weg.
 */
describe('(c) en (d) dynamisch: wat de app echt gebruikt, en "Alles wissen"', () => {
  let root: Root | undefined
  let host: HTMLElement

  beforeAll(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    // jsdom kent <dialog>.showModal en close niet.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false }
  })
  beforeEach(() => {
    vi.resetModules()
    host = document.createElement('div')
    document.body.append(host)
  })
  afterEach(() => {
    act(() => root?.unmount())
    root = undefined
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
    sessionStorage.clear()
  })

  const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
  const click = async (text: string) => {
    const b = button(text)
    expect(b, text).toBeTruthy()
    await act(async () => b!.click())
  }
  const settle = () => act(async () => new Promise((r) => setTimeout(r, 50)))

  it('elke geschreven sleutel en geopende database staat in de inventaris, en "Alles wissen" wist ze allemaal', async () => {
    const watched = watchIndexedDb()
    const geschreven: string[] = []
    const setItem = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      geschreven.push(k)
      setItem.call(this, k, v)
    })
    const navigate = vi.fn()
    const { default: App } = await import('../App')
    const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
    const services: AppServices = { files: createFileConnector({ window: chromeWindow().window }), navigate }
    root = createRoot(host)
    await act(async () => root!.render(<App policy={policy} services={services} />))
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())

    // Nieuw plan (IndexedDB, recente lijst, back-upherinnering), bewaren als bestand.
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.leeg.titel'))
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    await act(async () => host.querySelector<HTMLButtonElement>('button.plan-kop-knop')!.click())
    const voornaam = [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(t('editor.voornaam')))?.control as HTMLInputElement | undefined
    expect(voornaam).toBeTruthy()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(voornaam, 'Fictief')
      voornaam!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host.querySelector('#plan-titel')?.textContent).toBe('Fictief')
    await settle()
    await click(t('app.bewarenAlsBestand'))
    await settle()
    // De vlag na "Opnieuw beginnen" (versleuteling.md §11 punt 13), zoals de sleutelring ze zet.
    const { PASSKEY_OFF_FLAG } = await import('../storage')
    sessionStorage.setItem(PASSKEY_OFF_FLAG, '1')

    const inv = inventaris()
    const databases = [...new Set(watched.opened)]
    expect(databases.length).toBeGreaterThan(0)
    expect(databases.filter((d) => !inv.has(d))).toEqual([])
    // De back-upherinnering schreef haar tijdstip, en de sleutelring opende de eigen databases.
    expect(geschreven).toContain('signaleringsplan_backup_since')
    expect(databases).toEqual(expect.arrayContaining(['binnenzak-signaleringsplan', 'binnenzak-signaleringsplan-sleutels']))
    expect([...new Set(geschreven)].filter((k) => !inv.has(k))).toEqual([])
    expect(Object.keys(localStorage).filter((k) => !inv.has(k))).toEqual([])
    expect(Object.keys(sessionStorage).filter((k) => !inv.has(k))).toEqual([])
    // (d) elke database uit de inventaris valt onder de wis van de origin.
    for (const d of signaleringsplanStorage().databases) expect(ORIGIN_DATABASES).toContain(d.name)

    // "Alles wissen op dit toestel" via het technische overzicht.
    await click(t('info.openen'))
    await click(t('info.allesWissen'))
    await vi.waitFor(() => expect(document.querySelector('dialog[role="alertdialog"]')).not.toBeNull())
    const bevestig = [...document.querySelectorAll('dialog[role="alertdialog"] button')].find((b) => b.textContent === t('info.allesWissen')) as HTMLButtonElement
    await act(async () => bevestig.click())
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('./'))
    expect(localStorage.length).toBe(0)
    // Na de wis staat alleen de vlag die de passkey-melding na het herladen toont, als er een passkey kon zijn.
    expect(Object.keys(sessionStorage).filter((k) => k !== PASSKEY_OFF_FLAG)).toEqual([])
    const over = (await watched.factory.databases()).map((d) => d.name)
    expect(over).toEqual([])
  }, 20_000)
})
