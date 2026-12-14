import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  SESSION_CHANNEL,
  clearRenderedPlan,
  endSharedSession,
  isSessionEndedMessage,
  isSessionEndedUrl,
  readBuildPolicy,
  sessionEndReason,
  storesFor,
  useIdleWipe,
  useSessionEndedBroadcast,
  type SessionChannel,
} from './deviceMode'
import { usePlanStore } from './usePlanStore'
import { LEGACY_KEY } from './format/storageMigration'

// #13, ADR-0007, B-01: de modus `shared` in de app.

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

describe('readBuildPolicy', () => {
  it('zonder config (null): personal', () => {
    expect(readBuildPolicy(null).mode).toBe('personal')
  })

  it('de build van deze repo heeft geen config.json: personal', () => {
    expect(readBuildPolicy().mode).toBe('personal')
  })

  it('een gedeelde config: shared met de timeout van de organisatie', () => {
    expect(readBuildPolicy({ deviceMode: 'shared', idleTimeoutMinutes: 5 })).toEqual({
      mode: 'shared',
      idleTimeoutMs: 300_000,
      source: 'organisatie-config',
    })
  })

  it('een kapotte waarde in de bundle: fail closed naar shared', () => {
    expect(readBuildPolicy({ deviceMode: 'gedeeld' }).mode).toBe('shared')
    expect(readBuildPolicy('shared').mode).toBe('shared')
  })
})

describe('isSessionEndedUrl', () => {
  it('herkent alleen de eigen parameter', () => {
    expect(isSessionEndedUrl('?sessie=beeindigd')).toBe(true)
    expect(isSessionEndedUrl('')).toBe(false)
    expect(isSessionEndedUrl('?sessie=iets')).toBe(false)
  })

  it('onderscheidt afmelden (alle tabbladen) van wissen in alleen dit tabblad', () => {
    expect(sessionEndReason('?sessie=beeindigd')).toBe('afgemeld')
    expect(sessionEndReason('?sessie=tabblad')).toBe('tabblad')
    expect(isSessionEndedUrl('?sessie=tabblad')).toBe(true)
    expect(sessionEndReason('?sessie=Beeindigd')).toBeNull()
    expect(sessionEndReason('')).toBeNull()
  })
})

/** Een nep-kanaal dat bijhoudt wat er gebeurt, in volgorde. */
function fakeChannel(log: string[]) {
  const ch: SessionChannel & { posted: unknown[]; closed: boolean } = {
    posted: [],
    closed: false,
    onmessage: null,
    postMessage(m: unknown) {
      log.push('post')
      ch.posted.push(m)
    },
    close() {
      ch.closed = true
    },
  }
  return ch
}

describe('isSessionEndedMessage', () => {
  it('aanvaardt alleen exact het eigen bericht', () => {
    expect(isSessionEndedMessage({ type: 'beeindigd' })).toBe(true)
    expect(isSessionEndedMessage({ type: 'beeindigd', extra: 1 })).toBe(false)
    expect(isSessionEndedMessage({ type: 'Beeindigd' })).toBe(false)
    expect(isSessionEndedMessage('beeindigd')).toBe(false)
    expect(isSessionEndedMessage(null)).toBe(false)
    expect(isSessionEndedMessage([])).toBe(false)
    expect(isSessionEndedMessage(Object.create({ type: 'beeindigd' }))).toBe(false)
  })
})

describe('useSessionEndedBroadcast', () => {
  function mount(enabled: boolean, onEnded: () => void, open: () => SessionChannel | undefined) {
    function Probe() {
      useSessionEndedBroadcast(enabled, onEnded, open)
      return null
    }
    root = createRoot(document.createElement('div'))
    act(() => root!.render(<Probe />))
  }

  it('beëindigt dit tabblad bij een geldig bericht van een ander tabblad', () => {
    const ch = fakeChannel([])
    const onEnded = vi.fn()
    mount(true, onEnded, () => ch)
    ch.onmessage!({ data: { type: 'beeindigd' } } as MessageEvent)
    expect(onEnded).toHaveBeenCalledTimes(1)
  })

  it('negeert andere berichten', () => {
    const ch = fakeChannel([])
    const onEnded = vi.fn()
    mount(true, onEnded, () => ch)
    for (const data of [null, 'beeindigd', { type: 'iets' }, { type: 'beeindigd', naam: 'x' }]) {
      ch.onmessage!({ data } as MessageEvent)
    }
    expect(onEnded).not.toHaveBeenCalled()
  })

  it('in personal opent het geen kanaal, en bij afbreken sluit het kanaal', () => {
    const open = vi.fn(() => fakeChannel([]))
    mount(false, vi.fn(), open)
    expect(open).not.toHaveBeenCalled()
    act(() => root!.unmount())
    root = undefined

    const ch = fakeChannel([])
    mount(true, vi.fn(), () => ch)
    act(() => root!.unmount())
    root = undefined
    expect(ch.closed).toBe(true)
  })

  it('zonder BroadcastChannel start de app gewoon', () => {
    expect(() => mount(true, vi.fn(), () => undefined)).not.toThrow()
  })
})

describe('usePlanStore in de modus shared', () => {
  type Store = ReturnType<typeof usePlanStore>
  beforeEach(() => vi.useFakeTimers())

  function Probe({ onStore, stores }: { onStore: (s: Store) => void; stores: ReturnType<typeof storesFor> }) {
    const store = usePlanStore(stores.store, stores.storage)
    useEffect(() => {
      onStore(store)
    })
    return null
  }

  it('raakt localStorage en IndexedDB niet aan, en migreert niets uit localStorage', async () => {
    // Een restant van een oudere versie: in shared mag dat niet ingelezen worden.
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ familyMember: { name: 'Sam' }, aspects: [] }))
    const idb = { open: vi.fn(), deleteDatabase: vi.fn(), databases: vi.fn() }
    vi.stubGlobal('indexedDB', idb)
    const spies = (['getItem', 'setItem', 'removeItem', 'clear', 'key'] as const).map((m) => vi.spyOn(Storage.prototype, m))

    const stores = storesFor('shared')
    const ref: { current?: Store } = {}
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(<Probe stores={stores} onStore={(s) => { ref.current = s }} />))
    await act(async () => {})
    expect(ref.current!.status).toBe('ready')
    expect(ref.current!.plan.familyMember.name).toBe('')

    act(() => ref.current!.update((d) => { d.familyMember.name = 'Testkind' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(ref.current!.savedAt).not.toBeNull()
    expect(ref.current!.storageUnavailable).toBeNull()

    for (const s of spies) expect(s).not.toHaveBeenCalled()
    expect(idb.open).not.toHaveBeenCalled()
    expect(stores.pageStorage.getItem('gezinsplan_page_size')).toBeNull()
  })

  it('personal houdt de gewone opslag', () => {
    const s = storesFor('personal')
    expect(s.store).toBeUndefined()
    expect(s.storage).toBeUndefined()
  })
})

describe('endSharedSession', () => {
  it('wist IndexedDB, localStorage en sessionStorage en navigeert naar het eindscherm', async () => {
    const factory = new IDBFactory()
    await new Promise<void>((resolve) => {
      const req = factory.open('binnenzak-gezinsplan', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('s')
      req.onsuccess = () => {
        req.result.close()
        resolve()
      }
    })
    vi.stubGlobal('indexedDB', factory)
    localStorage.setItem('gezinsplan_page_size', 'A3')
    sessionStorage.setItem('msal.token', 'x')
    const log: string[] = []
    const ch = fakeChannel(log)
    const navigate = vi.fn(() => log.push('navigate'))
    const result = await endSharedSession({ navigate, openChannel: () => ch })
    expect(result.ok).toBe(true)
    // Afmelden: eerst de andere tabbladen verwittigen, dan pas deze pagina verlaten.
    expect(ch.posted).toEqual([{ type: 'beeindigd' }])
    expect(ch.closed).toBe(true)
    expect(log).toEqual(['post', 'navigate'])
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect((await factory.databases()).length).toBe(0)
    expect(navigate).toHaveBeenCalledWith('./?sessie=beeindigd')
  })

  it('navigeert ook als niet alles gewist kon worden: het geheugen moet weg', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('indexedDB', { deleteDatabase: () => { throw new DOMException('x', 'InvalidStateError') } })
    const navigate = vi.fn()
    const ch = fakeChannel([])
    const result = await endSharedSession({ navigate, openChannel: () => ch })
    expect(result.failed).toContain('indexeddb')
    expect(navigate).toHaveBeenCalled()
    expect(ch.posted).toEqual([{ type: 'beeindigd' }])
  })

  it('inactiviteit wist alleen dit tabblad: geen bericht naar de andere', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    const open = vi.fn(() => fakeChannel([]))
    const navigate = vi.fn()
    await endSharedSession({ reason: 'tabblad', navigate, openChannel: open })
    expect(open).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith('./?sessie=tabblad')
  })

  it('een tabblad dat zelf het bericht kreeg, zendt het niet opnieuw uit', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    const open = vi.fn(() => fakeChannel([]))
    const navigate = vi.fn()
    await endSharedSession({ announce: false, navigate, openChannel: open })
    expect(open).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith('./?sessie=beeindigd')
  })

  it('een kanaal dat gooit, houdt het wissen niet tegen', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    const navigate = vi.fn()
    localStorage.setItem('x', 'y')
    await endSharedSession({
      navigate,
      openChannel: () => ({ onmessage: null, postMessage: () => { throw new Error('x') }, close: () => {} }),
    })
    expect(localStorage.length).toBe(0)
    expect(navigate).toHaveBeenCalled()
  })

  it('het kanaal heet binnenzak-sessie', () => {
    expect(SESSION_CHANNEL).toBe('binnenzak-sessie')
  })
})

describe('useIdleWipe', () => {
  beforeEach(() => vi.useFakeTimers())

  function mount(enabled: boolean, onExpire: () => void) {
    const ref: { current?: ReturnType<typeof useIdleWipe> } = {}
    function Probe() {
      const idle = useIdleWipe(enabled, 15 * 60_000, onExpire)
      useEffect(() => {
        ref.current = idle
      })
      return null
    }
    root = createRoot(document.createElement('div'))
    act(() => root!.render(<Probe />))
    return ref as { current: ReturnType<typeof useIdleWipe> }
  }

  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

  it('waarschuwt na 14 minuten, verlengen werkt, en na 15 minuten zonder activiteit wist het', async () => {
    const onExpire = vi.fn()
    const idle = mount(true, onExpire)
    await advance(14 * 60_000 - 1_000)
    expect(idle.current.warningMsLeft).toBeNull()
    await advance(1_000)
    expect(idle.current.warningMsLeft).toBe(60_000)
    // Gewone activiteit tijdens de waarschuwing verlengt niet.
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })) })
    act(() => idle.current.extend())
    expect(idle.current.warningMsLeft).toBeNull()
    await advance(10 * 60_000)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })) })
    await advance(14 * 60_000 + 59_000)
    expect(onExpire).not.toHaveBeenCalled()
    await advance(1_000)
    expect(onExpire).toHaveBeenCalledTimes(1)
  })

  it('mousemove telt niet als activiteit', async () => {
    const onExpire = vi.fn()
    mount(true, onExpire)
    await advance(10 * 60_000)
    act(() => { window.dispatchEvent(new MouseEvent('mousemove')) })
    await advance(5 * 60_000)
    expect(onExpire).toHaveBeenCalledTimes(1)
  })

  it('in personal gebeurt er niets', async () => {
    const onExpire = vi.fn()
    mount(false, onExpire)
    await advance(60 * 60_000)
    expect(onExpire).not.toHaveBeenCalled()
  })
})

describe('clearRenderedPlan (bfcache, #76)', () => {
  it('haalt het getoonde plan uit de DOM, zodat de momentopname voor de back/forward-cache leeg is', () => {
    document.body.innerHTML = '<div id="root"><input value="Fictief kind"><p>Fictief plan</p></div>'
    clearRenderedPlan()
    expect(document.getElementById('root')?.childNodes.length).toBe(0)
    expect(document.body.textContent).not.toContain('Fictief')
    document.body.innerHTML = ''
  })

  it('zonder #root: geen fout', () => {
    document.body.innerHTML = ''
    expect(() => clearRenderedPlan()).not.toThrow()
  })
})
