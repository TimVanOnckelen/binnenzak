import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RECENT_DATABASE, createKeySource, createKeyStore, createRecentStore, enablePasskey, registerPasskey, type DevicePolicy } from '@binnenzak/core'
import { createEncryptedStore, createIndexedDbConnector } from '@binnenzak/connectors'
import { fakeAuthenticator } from '../../../packages/core/src/crypto/passkey.testkit'
import { fixture } from '../../../packages/core/src/testkit'
import { t } from './i18n'

// #12 na de samenvoeging met main: de versleuteling naast de gedeelde modus (#13) en de
// startvolgorde. Spec versleuteling.md §3.3 (vergrendeld), §7 punt 12 (shared), startscherm §3.5.

vi.mock('html-to-image', () => ({ toSvg: vi.fn(async () => ''), toPng: vi.fn(async () => '') }))

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

const APP = 'gezinsplan'
const KEY_DB = 'binnenzak-gezinsplan-sleutels'
let factory: IDBFactory
let root: Root | undefined
let host: HTMLElement | undefined

beforeEach(() => {
  factory = new IDBFactory()
  vi.stubGlobal('indexedDB', factory)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  // De sleutelring is één per tabblad (module-singleton): elke test is een nieuw tabblad.
  vi.resetModules()
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

async function render(mode: DevicePolicy['mode']) {
  const { default: App } = await import('./App')
  const { DeviceSessionContext } = await import('./deviceMode')
  const policy: DevicePolicy = { mode, idleTimeoutMs: 15 * 60_000, source: mode === 'shared' ? 'organisatie-config' : 'default' }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => {
    root!.render(
      <DeviceSessionContext.Provider value={{ policy, startWipe: null, sessionEnded: false }}>
        <App />
      </DeviceSessionContext.Provider>,
    )
  })
}

const databaseNames = async () => (await factory.databases()).map((d) => d.name)

/**
 * Wacht tot de app klaar is (na KeyGate) en gaat naar de editor. Zonder bewaard plan opent sinds
 * #104 eerst het startscherm; deze tests willen de editor, dus dan "Nieuw plan".
 */
async function toEditor() {
  await vi.waitFor(() => {
    expect(host!.querySelector('.editor-pane, .start')).not.toBeNull()
    expect(host!.querySelector('.loading')).toBeNull()
  })
  if (host!.querySelector('.start')) {
    const nieuw = [...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === t('start.nieuw'))
    expect(nieuw).toBeTruthy()
    await act(async () => nieuw!.click())
  }
  await vi.waitFor(() => expect(host!.querySelector('.editor-pane')).not.toBeNull())
  await vi.waitFor(() => expect(host!.querySelector('.editor-pane .loading')).toBeNull())
}

describe('gedeelde modus en versleuteling (spec §7 punt 12, #13)', () => {
  it('in shared: geen sleutel-DB, geen plan-DB en geen binnenzak-recent, en toch een werkende editor', async () => {
    await render('shared')
    await toEditor()
    // Even laten lopen: een luie getKeyring() zou hier de sleutel-DB nog aanmaken.
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    const names = await databaseNames()
    expect(names).not.toContain(KEY_DB)
    expect(names).not.toContain('binnenzak-gezinsplan')
    expect(names).not.toContain(RECENT_DATABASE)
  })

  it('tegenproef in personal: de sleutel-DB wordt wel aangemaakt (de test hierboven kan dus falen)', async () => {
    await render('personal')
    await toEditor()
    await vi.waitFor(async () => expect(await databaseNames()).toContain(KEY_DB))
  })
})

describe('startvolgorde met een passkey (spec §3.3, toestand vergrendeld)', () => {
  it('het ontgrendelscherm komt vóór het plan: geen editor en geen plantekst zolang er niet ontgrendeld is', async () => {
    // Een toestel waar de passkey al aanstaat, met een bewaard plan (fictieve gegevens).
    const marker = 'MARKER-vergrendeld-7f3a'
    const keys = createKeyStore({ app: APP, indexedDB: factory })
    const source = createKeySource(keys)
    const store = createEncryptedStore(createIndexedDbConnector({ app: APP, indexedDB: factory }), { app: APP, keys: source })
    await store.save(`{"plan":"${marker}"}`, { id: '4b7a0c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d', name: APP })
    const a = fakeAuthenticator({ prfOnCreate: true })
    const reg = await registerPasskey(a.env, 'Gezinsplan op dit toestel')
    await enablePasskey({ source, store, app: APP, registration: { ...reg, prf: reg.prf! } })

    await render('personal')
    await vi.waitFor(() => expect(host!.textContent).toContain(t('versleuteling.unlockTitle')))
    expect(host!.querySelector('.editor-pane')).toBeNull()
    expect(host!.textContent).not.toContain(marker)
    // Ontgrendelen kan met het toetsenbord: de knop is een echte knop.
    const button = [...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === t('versleuteling.unlockButton'))
    expect(button).toBeTruthy()
  })
})

describe('wissen met de passkey aan (spec §11 punt 13, review van #12)', () => {
  /** Een toestel met een bewaard plan en de passkey aan; de browser krijgt de nep-authenticator. */
  async function deviceWithPasskey() {
    const keys = createKeyStore({ app: APP, indexedDB: factory })
    const source = createKeySource(keys)
    const store = createEncryptedStore(createIndexedDbConnector({ app: APP, indexedDB: factory }), { app: APP, keys: source })
    await store.save('{"plan":"fictief"}', { id: '4b7a0c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d', name: APP })
    const a = fakeAuthenticator({ prfOnCreate: true })
    const reg = await registerPasskey(a.env, 'Gezinsplan op dit toestel')
    await enablePasskey({ source, store, app: APP, registration: { ...reg, prf: reg.prf! } })
    keys.close()
    vi.stubGlobal('PublicKeyCredential', { signalUnknownCredential: a.env.signalUnknownCredential })
    vi.stubGlobal('navigator', { ...navigator, credentials: a.env.credentials })
    return a
  }

  const click = async (el: Element | undefined) => {
    expect(el).toBeTruthy()
    await act(async () => (el as HTMLElement).click())
  }
  const byText = (selector: string, text: string) => [...host!.querySelectorAll(selector)].find((b) => b.textContent?.trim() === text)

  it('de bevestiging en de melding zeggen dat de passkey uit gaat; het nieuwe plan staat onder laag 1', async () => {
    const a = await deviceWithPasskey()
    await render('personal')
    await vi.waitFor(() => expect(byText('button', t('versleuteling.unlockButton'))).toBeTruthy())
    await click(byText('button', t('versleuteling.unlockButton')))
    await toEditor()

    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    await click(byText('button', t('app.bestand')))
    await click(byText('[role="menuitem"]', t('app.toestelWissen')))
    await vi.waitFor(() => expect(host!.textContent).toContain(t('app.gewistPasskeyUit')))
    expect(confirm).toHaveBeenCalledWith(t('app.allesWissenMetPasskey'))
    expect(a.calls.signal).toBe(1)
    // De passkey staat echt uit: een volgende start is niet vergrendeld.
    const keys = createKeyStore({ app: APP, indexedDB: factory })
    await vi.waitFor(async () => expect((await keys.get('dek'))?.mode).not.toBe('passkey'))
    keys.close()
  })

  it('zonder passkey: de gewone bevestiging, en geen melding over een passkey', async () => {
    await render('personal')
    await toEditor()
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    await click(byText('button', t('app.bestand')))
    await click(byText('[role="menuitem"]', t('app.toestelWissen')))
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledWith(t('app.allesWatGezinsplanOpDit')))
    await vi.waitFor(() => expect(host!.textContent).toContain(t('app.alleGegevensOpDitToestel')))
    expect(host!.textContent).not.toContain(t('app.gewistPasskeyUit'))
  })
})

describe('"Opnieuw beginnen" op het ontgrendelscherm (spec §11 punt 13 en 18, review van #12)', () => {
  const PLAN_ID = '4b7a0c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d'
  const OTHER_ID = '9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f'

  async function deviceWithPasskey() {
    const keys = createKeyStore({ app: APP, indexedDB: factory })
    const source = createKeySource(keys)
    const store = createEncryptedStore(createIndexedDbConnector({ app: APP, indexedDB: factory }), { app: APP, keys: source })
    await store.save('{"plan":"fictief"}', { id: PLAN_ID, name: APP })
    const a = fakeAuthenticator({ prfOnCreate: true })
    const reg = await registerPasskey(a.env, 'Gezinsplan op dit toestel')
    await enablePasskey({ source, store, app: APP, registration: { ...reg, prf: reg.prf! } })
    keys.close()
    store.close()
    vi.stubGlobal('PublicKeyCredential', { signalUnknownCredential: a.env.signalUnknownCredential })
    vi.stubGlobal('navigator', { ...navigator, credentials: a.env.credentials })
    return a
  }
  const recent = (app: string) => createRecentStore({ app, mode: () => 'personal', indexedDB: factory, log: () => {} })
  const byText = (selector: string, text: string) => [...host!.querySelectorAll(selector)].find((b) => b.textContent?.trim() === text)

  it('de bevestiging noemt de passkey, in de toon van de andere wis-bevestigingen', async () => {
    await deviceWithPasskey()
    await render('personal')
    await vi.waitFor(() => expect(byText('button', t('versleuteling.unlockLost'))).toBeTruthy())
    await act(async () => (byText('button', t('versleuteling.unlockLost')) as HTMLElement).click())
    // Annuleren: zo blijft het toestel ongewijzigd en is er geen herlaadbeurt nodig.
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    await act(async () => (byText('button', t('versleuteling.unlockStartOver')) as HTMLElement).click())
    expect(confirm).toHaveBeenCalledWith(t('versleuteling.unlockStartOverConfirm'))
    const text = t('versleuteling.unlockStartOverConfirm')
    expect(text).toMatch(/passkey/i)
    expect(text).toContain('opnieuw aanzet')
    // Nog altijd vergrendeld: annuleren wist niets.
    expect(host!.textContent).toContain(t('versleuteling.unlockTitle'))
  })

  it('na forgetEverything en herladen: een melding dat de passkey uit staat, één keer, zonder inhoud in sessionStorage', async () => {
    await deviceWithPasskey()
    const { forgetEverything, getKeyring } = await import('./keyring')
    await forgetEverything(getKeyring())
    // Alleen een vaste vlag: geen inhoud, geen naam, geen id.
    const stored = Object.keys(sessionStorage).map((k) => `${k}=${sessionStorage.getItem(k)}`)
    expect(stored).toEqual(['binnenzak_gezinsplan_passkey_uit=1'])

    // "Herladen": een nieuw tabblad met dezelfde opslag.
    vi.resetModules()
    await render('personal')
    await vi.waitFor(() => expect(host!.textContent).toContain(t('app.gewistPasskeyUit')))
    expect(host!.textContent).not.toContain(t('versleuteling.unlockTitle'))
    // De vlag is meteen weg: een volgende herlaadbeurt toont de melding niet opnieuw.
    expect(sessionStorage.length).toBe(0)
  })

  it('zonder de vlag geen melding over de passkey bij de start', async () => {
    await render('personal')
    await toEditor()
    expect(host!.textContent).not.toContain(t('app.gewistPasskeyUit'))
  })

  it('forgetEverything wist ook de recente lijst van deze app, niet die van een andere app', async () => {
    await deviceWithPasskey()
    const mine = recent(APP)
    await mine.add({ kind: 'indexeddb', key: PLAN_ID })
    mine.close()
    const other = recent('andere-app')
    await other.add({ kind: 'indexeddb', key: OTHER_ID })
    other.close()

    const { forgetEverything, getKeyring } = await import('./keyring')
    await forgetEverything(getKeyring())

    const after = recent(APP)
    expect(await after.list()).toEqual([])
    after.close()
    const otherAfter = recent('andere-app')
    expect((await otherAfter.list()).map((r) => r.key)).toEqual([OTHER_ID])
    otherAfter.close()
  })
})

describe('geen stille klare kopie bij PNG, SVG en afdrukken (spec §4.1, review van #12)', () => {
  /** Een toestel met een plan dat uit een versleuteld bestand kwam (meta encryptedOrigin, §11 punt 16). */
  async function planFromEncryptedFile(encrypted: boolean) {
    const { emptyPlan } = await import('./model')
    const { newDocumentMeta, serializePlan } = await import('./format/gezinsplan')
    const { CURRENT_KEY, MIGRATED_KEY } = await import('./format/storageMigration')
    const { ENCRYPTED_ORIGIN_KEY } = await import('./usePlanStore')
    const plan = emptyPlan()
    const keys = createKeyStore({ app: APP, indexedDB: factory })
    const store = createEncryptedStore(createIndexedDbConnector({ app: APP, indexedDB: factory }), { app: APP, keys: createKeySource(keys) })
    await store.saveAtomic(serializePlan(plan, newDocumentMeta()), { id: plan.id, name: APP }, {
      meta: { [MIGRATED_KEY]: true, [CURRENT_KEY]: plan.id, ...(encrypted ? { [ENCRYPTED_ORIGIN_KEY]: plan.id } : {}) },
    })
    keys.close()
    store.close()
  }

  async function ready() {
    await render('personal')
    await toEditor()
  }
  const byText = (selector: string, text: string) => [...host!.querySelectorAll(selector)].find((b) => b.textContent?.trim() === text)
  const click = async (el: Element | undefined) => {
    expect(el).toBeTruthy()
    await act(async () => (el as HTMLElement).click())
  }
  const menuItem = async (label: string) => {
    await click(byText('button', t('app.bestand')))
    await click(byText('[role="menuitem"]', label))
  }
  const flush = () => act(async () => new Promise((r) => setTimeout(r, 30)))

  it.each([
    ['Exporteren als PNG', () => menuItem(t('app.exporterenAlsPng')), 'toPng'],
    ['Exporteren als SVG', () => menuItem(t('app.exporterenAlsSvg')), 'toSvg'],
    ['Afdrukken', () => click(byText('button', t('app.afdrukken'))), 'toPng'],
  ] as const)('%s: eerst de bevestiging; annuleren maakt geen kopie', async (_naam, kies, fn) => {
    await planFromEncryptedFile(true)
    await ready()
    const image = await import('html-to-image')
    vi.mocked(image[fn]).mockClear()
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    const print = vi.fn()
    vi.stubGlobal('print', print)
    await kies()
    await flush()
    expect(confirm).toHaveBeenCalledWith(t('versleuteling.passphraseSavePlainConfirm'))
    expect(image[fn]).not.toHaveBeenCalled()
    expect(print).not.toHaveBeenCalled()
  })

  it('na een expliciete keuze gaat de export wel door', async () => {
    await planFromEncryptedFile(true)
    await ready()
    const image = await import('html-to-image')
    vi.mocked(image.toPng).mockClear()
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    await menuItem(t('app.exporterenAlsPng'))
    await flush()
    expect(confirm).toHaveBeenCalledWith(t('versleuteling.passphraseSavePlainConfirm'))
    await vi.waitFor(() => expect(image.toPng).toHaveBeenCalled())
  })

  it('een gewoon plan: geen bevestiging bij PNG, SVG of afdrukken', async () => {
    await planFromEncryptedFile(false)
    await ready()
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    vi.stubGlobal('print', vi.fn())
    await menuItem(t('app.exporterenAlsPng'))
    await menuItem(t('app.exporterenAlsSvg'))
    await click(byText('button', t('app.afdrukken')))
    await flush()
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('alleen-lezen plan uit een versleuteld bestand: geen stille klare kopie (§4.1, review van PR #77)', () => {
  // Een plan met een nieuwer schema (alleen-lezen) dat ooit uit een versleuteld bestand kwam. De
  // herkomst moet ook gelden na herladen en via "Verder met je laatste plan", niet alleen na
  // het openen van het bestand zelf.
  const TEXT_99 = fixture('toekomst/schema-99.binnenzak').text

  async function newerFromEncryptedFile({ inRecent }: { inRecent: boolean }) {
    const { openText } = await import('./format/gezinsplan')
    const { CURRENT_KEY, MIGRATED_KEY } = await import('./format/storageMigration')
    const { ENCRYPTED_ORIGIN_KEY } = await import('./usePlanStore')
    const id = openText(TEXT_99).plan.id
    const keys = createKeyStore({ app: APP, indexedDB: factory })
    const store = createEncryptedStore(createIndexedDbConnector({ app: APP, indexedDB: factory }), { app: APP, keys: createKeySource(keys) })
    await store.saveAtomic(TEXT_99, { id, name: APP }, {
      meta: { [MIGRATED_KEY]: true, [CURRENT_KEY]: id, [ENCRYPTED_ORIGIN_KEY]: id },
    })
    keys.close()
    store.close()
    if (inRecent) {
      const recent = createRecentStore({ app: APP, mode: () => 'personal', indexedDB: factory, log: () => {} })
      await recent.add({ kind: 'indexeddb', key: id })
      recent.close()
    }
  }

  const byText = (selector: string, text: string) => [...host!.querySelectorAll(selector)].find((b) => b.textContent?.trim() === text)
  const click = async (el: Element | undefined) => {
    expect(el).toBeTruthy()
    await act(async () => (el as HTMLElement).click())
  }
  const menuItem = async (label: string) => {
    await click(byText('button', t('app.bestand')))
    await click(byText('[role="menuitem"]', label))
  }
  const flush = () => act(async () => new Promise((r) => setTimeout(r, 30)))
  const readOnlyShown = () => vi.waitFor(() => expect(byText('h2', t('app.alleenLezen'))).toBeTruthy())

  const exports = [
    ['Exporteren als PNG', () => menuItem(t('app.exporterenAlsPng')), 'toPng'],
    ['Exporteren als SVG', () => menuItem(t('app.exporterenAlsSvg')), 'toSvg'],
    ['Afdrukken', () => click(byText('button', t('app.afdrukken'))), 'toPng'],
  ] as const

  async function expectConfirmBeforeCopy(kies: () => Promise<void>, fn: 'toPng' | 'toSvg') {
    const image = await import('html-to-image')
    vi.mocked(image[fn]).mockClear()
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    const print = vi.fn()
    vi.stubGlobal('print', print)
    await kies()
    await flush()
    expect(confirm).toHaveBeenCalledWith(t('versleuteling.passphraseSavePlainConfirm'))
    expect(image[fn]).not.toHaveBeenCalled()
    expect(print).not.toHaveBeenCalled()
  }

  it.each(exports)('na herladen (start in de toestand blocked), %s: eerst de bevestiging', async (_naam, kies, fn) => {
    await newerFromEncryptedFile({ inRecent: false })
    await render('personal')
    await toEditor()
    await readOnlyShown()
    await expectConfirmBeforeCopy(kies, fn)
  })

  it.each(exports)('via "Verder met je laatste plan", %s: eerst de bevestiging', async (_naam, kies, fn) => {
    await newerFromEncryptedFile({ inRecent: true })
    await render('personal')
    await toEditor()
    await readOnlyShown()
    // Terug naar het eigen (lege) plan, en dan via het startscherm het alleen-lezen plan weer openen.
    await click(byText('button', t('app.terugNaarMijnPlan')))
    expect(byText('h2', t('app.alleenLezen'))).toBeUndefined()
    await menuItem(t('start.menu'))
    await vi.waitFor(() => expect(host!.querySelector('.start-choice')?.textContent).toContain(t('start.verder')))
    await click(host!.querySelector('.start-choice')!)
    await readOnlyShown()
    await expectConfirmBeforeCopy(kies, fn)
  })
})

describe('wissen als de recente lijst niet gewist kan worden (review van PR #77)', () => {
  it('de plannen worden toch gewist, er wordt alleen een foutnaam gelogd, en de fout wordt gemeld', async () => {
    const SECRET = 'MARKER-wissen-3c9e'
    const { emptyPlan } = await import('./model')
    const { newDocumentMeta, serializePlan } = await import('./format/gezinsplan')
    const { CURRENT_KEY, MIGRATED_KEY } = await import('./format/storageMigration')
    const plan = emptyPlan()
    plan.familyMember.name = SECRET
    const keys = createKeyStore({ app: APP, indexedDB: factory })
    const seeded = createEncryptedStore(createIndexedDbConnector({ app: APP, indexedDB: factory }), { app: APP, keys: createKeySource(keys) })
    await seeded.saveAtomic(serializePlan(plan, newDocumentMeta()), { id: plan.id, name: APP }, {
      meta: { [MIGRATED_KEY]: true, [CURRENT_KEY]: plan.id },
    })
    keys.close()
    seeded.close()

    // De recente lijst kan niet geopend worden (bv. een kapotte database); de rest werkt gewoon.
    const real = factory
    vi.stubGlobal('indexedDB', {
      open: (name: string, version?: number) => {
        if (name === RECENT_DATABASE) throw new DOMException(SECRET, 'UnknownError')
        return real.open(name, version)
      },
      deleteDatabase: (name: string) => real.deleteDatabase(name),
      databases: () => real.databases(),
      cmp: (a: unknown, b: unknown) => real.cmp(a, b),
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await render('personal')
    await toEditor()
    await vi.waitFor(() => expect(host!.textContent).toContain(SECRET))
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    await act(async () => (([...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === t('app.bestand'))) as HTMLElement).click())
    await act(async () => (([...host!.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.trim() === t('app.toestelWissen'))) as HTMLElement).click())

    // De fout wordt gemeld, in plaats van een vals "alles gewist".
    await vi.waitFor(() => expect(host!.textContent).toContain(t('app.wipeRecentFailed')))
    expect(host!.textContent).not.toContain(t('app.alleGegevensOpDitToestel'))
    // De plannen zijn toch gewist: niet meer op het scherm en niet meer in IndexedDB.
    expect(host!.textContent).not.toContain(SECRET)
    const conn = createIndexedDbConnector({ app: APP, indexedDB: real })
    expect(await conn.list()).toEqual([])
    conn.close?.()
    // Alleen een foutnaam in de logs, nooit inhoud.
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    expect(log.mock.calls.flat().some((x) => x instanceof Error)).toBe(false)
  })
})
