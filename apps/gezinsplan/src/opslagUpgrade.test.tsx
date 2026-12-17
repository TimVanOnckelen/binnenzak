import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  createKeySource,
  createKeyStore,
  createRecentStore,
  enablePasskey,
  evaluatePrf,
  registerPasskey,
  unlockWithPasskey,
  type WebAuthnEnv,
} from '@binnenzak/core'
import { createEncryptedStore, createIndexedDbConnector } from '@binnenzak/connectors'
import { fixture } from '../../../packages/core/src/testkit'
import { fakeAuthenticator, inPageRealm } from '../../../packages/core/src/crypto/passkey.testkit'
import { usePlanStore } from './usePlanStore'
import { getKeyring } from './keyring'
import { findLastPlan } from './recentPlans'
import { openText } from './format/gezinsplan'

/*
 * #172: een toestel met opslag van vóór de verhuizing opent daarna zonder verlies.
 *
 * Het "oude" toestel wordt hier gebouwd zoals keyring.ts dat vóór #172 deed: createKeyStore,
 * createKeySource, createEncryptedStore en createIndexedDbConnector met de app-ID `gezinsplan`, en
 * meta `current` en `encryptedOrigin`. Daarna opent de app via getKeyring() en usePlanStore.
 * Waarom: als de verhuizing een naam, de app-ID, de AAD of de sleutelafleiding ongemerkt wijzigt,
 * is het plan van een bestaande gebruiker onleesbaar, of maakt de app stil een nieuwe sleutel en
 * lijkt het plan weg (ADR-0004). Alleen fictieve gegevens.
 */

type Store = ReturnType<typeof usePlanStore>

const APP = 'gezinsplan'
const PLAN = fixture('geldig/plan-v4.binnenzak').text
const PLAN_ID = openText(PLAN).plan.id

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

/** Het toestel van vóór #172, met een eigen nep-IndexedDB als `globalThis.indexedDB`. */
async function oldDevice(withPasskey?: WebAuthnEnv) {
  vi.stubGlobal('indexedDB', new IDBFactory())
  const keys = createKeyStore({ app: APP })
  const source = createKeySource(keys)
  const store = createEncryptedStore(createIndexedDbConnector({ app: APP }), { app: APP, keys: source })
  await store.saveAtomic(PLAN, { id: PLAN_ID, name: 'gezinsplan' }, {
    // Zoals de app ze vandaag schrijft: na de eerste start staat `migratedFromLocalStorage` altijd.
    meta: { current: PLAN_ID, encryptedOrigin: PLAN_ID, migratedFromLocalStorage: true },
  })
  if (withPasskey) {
    const reg = await registerPasskey(withPasskey, 'Gezinsplan op dit toestel')
    const prf = reg.prf ?? (await evaluatePrf(withPasskey, reg.credentialId, reg.prfSalt))
    await enablePasskey({ source, store, app: APP, registration: { ...reg, prf } })
  }
  const recent = createRecentStore({ app: APP, mode: () => 'personal' })
  await recent.add({ kind: 'indexeddb', key: PLAN_ID })
  recent.close()
  const keyBefore = await keys.get('dek')
  keys.close()
  return { keyBefore }
}

function Probe({ onStore }: { onStore: (s: Store) => void }) {
  // Zonder argumenten: de standaardopslag van de app (getKeyring) en localStorage.
  const store = usePlanStore()
  useEffect(() => {
    onStore(store)
  })
  return null
}

async function mountDefault(): Promise<{ current: Store }> {
  const ref: { current?: Store } = {}
  root = createRoot(document.createElement('div'))
  await act(async () => root!.render(<Probe onStore={(s) => (ref.current = s)} />))
  for (let i = 0; i < 100 && ref.current?.status !== 'ready'; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
  expect(ref.current?.status).toBe('ready')
  return ref as { current: Store }
}

describe('bestaande opslag na de verhuizing (#172)', () => {
  it('opent hetzelfde plan met hetzelfde id, houdt de herkomst, de recente lijst en de toestelsleutel', async () => {
    const { keyBefore } = await oldDevice()
    expect(keyBefore).toBeDefined()

    const s = await mountDefault()
    expect(s.current.storedId).toBe(PLAN_ID)
    expect(s.current.documentId).toBe(PLAN_ID)
    expect(s.current.documentPlan).toEqual(openText(PLAN).plan)
    // De herkomstvlag uit `encryptedOrigin` (#12 §4.1) is gelezen: geen stille klare kopie.
    expect(s.current.fromEncryptedFile).toBe(true)
    expect(s.current.storageUnavailable).toBeNull()
    expect(s.current.autosaveBlocked).toBeNull()

    // De recente lijst wijst nog naar het plan, met de titel uit het document.
    const recent = createRecentStore({ app: APP, mode: () => 'personal' })
    const last = await findLastPlan(recent, s.current.peekStored, 'personal')
    recent.close()
    expect(last).toMatchObject({ key: PLAN_ID, title: 'Sam' })

    // Geen nieuwe toestelsleutel: hetzelfde record, dezelfde DEK-id.
    const keys = createKeyStore({ app: APP })
    expect(await keys.get('dek')).toEqual(keyBefore)
    expect(await keys.get('dek-nieuw')).toBeUndefined()
    keys.close()
    expect(await getKeyring().store.recordsDekId()).toBe(keyBefore!.dekId)
  })

  it('getKeyring() geeft in één tabblad altijd dezelfde sleutelring (nooit twee DEK\'s in het geheugen)', () => {
    expect(getKeyring()).toBe(getKeyring())
  })

  it('met een passkey: vergrendeld, ontgrendelen met dezelfde passkey opent hetzelfde plan', async () => {
    // De browser-WebAuthn van dit "toestel" is de nep-authenticator (passkey.testkit.ts).
    // inPageRealm: anders opent in jsdom elke passkey, en bewijst deze test niets.
    const env = inPageRealm(fakeAuthenticator({ prfOnCreate: false }).env)
    vi.stubGlobal('PublicKeyCredential', {})
    vi.stubGlobal('navigator', { ...navigator, credentials: env.credentials })
    const { keyBefore } = await oldDevice(env)
    expect(keyBefore).toMatchObject({ mode: 'passkey' })

    // Een nieuwe start van de app: een nieuwe module, dus een nieuwe sleutelring.
    vi.resetModules()
    const fresh = await import('./keyring')
    const k = fresh.getKeyring()
    expect(await fresh.isLocked(k)).toBe(true)
    // Een andere passkey opent het plan niet (ADR-0004).
    const other = inPageRealm(fakeAuthenticator().env)
    await expect(unlockWithPasskey({ source: k.source, env: other, app: APP, recordsDekId: await k.store.recordsDekId() })).rejects.toMatchObject({
      code: 'passkey-past-niet',
    })
    expect(await fresh.isLocked(k)).toBe(true)
    await fresh.unlock(k)
    expect(await fresh.isLocked(k)).toBe(false)

    const { text } = await k.store.open({ connector: 'indexeddb', id: PLAN_ID, name: 'gezinsplan', etag: '' })
    expect(openText(text).plan).toEqual(openText(PLAN).plan)
    expect(await k.store.getMeta('current')).toBe(PLAN_ID)
    expect(await k.store.getMeta('encryptedOrigin')).toBe(PLAN_ID)
    expect(await fresh.passkeyIsOn(k)).toBe(true)

    const keys = createKeyStore({ app: APP })
    expect(await keys.get('dek')).toEqual(keyBefore)
    keys.close()
  }, 20_000)
})
