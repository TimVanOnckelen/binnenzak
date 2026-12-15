import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RECENT_DATABASE, createKeySource, createKeyStore, enablePasskey, registerPasskey, type DevicePolicy } from '@binnenzak/core'
import { createEncryptedStore, createIndexedDbConnector } from '@binnenzak/connectors'
import { fakeAuthenticator } from '../../../packages/core/src/crypto/passkey.testkit'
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

describe('gedeelde modus en versleuteling (spec §7 punt 12, #13)', () => {
  it('in shared: geen sleutel-DB, geen plan-DB en geen binnenzak-recent, en toch een werkende editor', async () => {
    await render('shared')
    await vi.waitFor(() => expect(host!.querySelector('.editor-pane')).not.toBeNull())
    await vi.waitFor(() => expect(host!.querySelector('.editor-pane .loading')).toBeNull())
    // Even laten lopen: een luie getKeyring() zou hier de sleutel-DB nog aanmaken.
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    const names = await databaseNames()
    expect(names).not.toContain(KEY_DB)
    expect(names).not.toContain('binnenzak-gezinsplan')
    expect(names).not.toContain(RECENT_DATABASE)
  })

  it('tegenproef in personal: de sleutel-DB wordt wel aangemaakt (de test hierboven kan dus falen)', async () => {
    await render('personal')
    await vi.waitFor(() => expect(host!.querySelector('.editor-pane')).not.toBeNull())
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
