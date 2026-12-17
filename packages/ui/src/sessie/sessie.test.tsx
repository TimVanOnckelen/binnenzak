// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RECENT_DATABASE, createRecentStore, type SessionChannel } from '@binnenzak/core'
import { expectNothingStored, watchIndexedDb } from '../../../core/src/testkit'
import { useIdleWipe, useLicenseSharedEscalation, useRecentPlans, useSessionEndedBroadcast, useSharedLifecycle, type RecentPlans } from './index'

// #172: verhuisd uit Gezinsplan (deviceMode.ts, recentPlans.ts). De bestaande tests van de app
// (deviceMode.test.tsx, startscherm.test.tsx) blijven ongewijzigd; hier vooral: de modus `shared`
// bewaart niets (ADR-0007). Alleen fictieve gegevens.

const ID = '00000000-0000-4000-8000-000000000172'
const DBS = ['binnenzak-testapp', 'binnenzak-testapp-sleutels', RECENT_DATABASE]

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  document.body.innerHTML = ''
})

function render(el: React.ReactElement) {
  root = createRoot(document.createElement('div'))
  act(() => root!.render(el))
}

const waitIdb = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
  })

describe('useRecentPlans', () => {
  function Probe({ shared, onRecent }: { shared: boolean; onRecent: (r: RecentPlans) => void }) {
    const recent = useRecentPlans({ app: 'testapp', shared })
    useEffect(() => {
      onRecent(recent)
    })
    return null
  }

  it('in shared: remember schrijft niets, find geeft null, en binnenzak-recent ontstaat niet', async () => {
    const watched = watchIndexedDb()
    let recent!: RecentPlans
    render(<Probe shared onRecent={(r) => (recent = r)} />)
    recent.remember(ID)
    await waitIdb()
    expect(await recent.find(async () => ({ title: 'Fictief' }))).toBeNull()
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })

  it('wordt het tabblad tijdens de sessie shared, dan stopt de lijst meteen', async () => {
    const watched = watchIndexedDb()
    let recent!: RecentPlans
    render(<Probe shared={false} onRecent={(r) => (recent = r)} />)
    recent.remember(ID)
    await waitIdb()
    expect(watched.opened).toContain(RECENT_DATABASE)

    act(() => root!.render(<Probe shared onRecent={(r) => (recent = r)} />))
    const opensBefore = watched.opened.length
    recent.remember('00000000-0000-4000-8000-000000000173')
    await waitIdb()
    expect(await recent.find(async () => ({ title: 'Fictief' }))).toBeNull()
    expect(watched.opened.length).toBe(opensBefore)
    // Alleen de verwijzing van vóór de modus `shared` staat er.
    const check = createRecentStore({ app: 'testapp', mode: () => 'personal' })
    expect((await check.list()).map((r) => r.key)).toEqual([ID])
    check.close()
  })

  it('in personal: remember, find, forget en clear', async () => {
    watchIndexedDb()
    let recent!: RecentPlans
    render(<Probe shared={false} onRecent={(r) => (recent = r)} />)
    recent.remember(ID)
    await waitIdb()
    expect(await recent.find(async () => ({ title: 'Fictief' }))).toMatchObject({ key: ID, title: 'Fictief' })
    expect(await recent.forget(ID)).toBe(true)
    expect(await recent.find(async () => ({ title: 'Fictief' }))).toBeNull()
    await expect(recent.clear()).resolves.toBeUndefined()
  })
})

describe('useSharedLifecycle', () => {
  function Probe(props: Parameters<typeof useSharedLifecycle>[0]) {
    useSharedLifecycle(props)
    return null
  }
  const pageEvent = (type: string, persisted: boolean) => {
    const e = new Event(type) as PageTransitionEvent
    Object.defineProperty(e, 'persisted', { value: persisted })
    return e
  }

  it('terug uit de bfcache: wist alles (ook sessionStorage) met de databases van de app, en herlaadt naar het eindscherm', async () => {
    const watched = watchIndexedDb()
    localStorage.setItem('iets', 'Fictief kind')
    sessionStorage.setItem('iets', 'Fictief kind')
    const navigate = vi.fn()
    const leaving = { current: false }
    render(<Probe enabled hasUnsavedWork={false} leaving={leaving} knownDatabases={DBS} navigate={navigate} />)
    act(() => {
      window.dispatchEvent(pageEvent('pageshow', true))
    })
    await waitIdb()
    expect(leaving.current).toBe(true)
    expect(navigate).toHaveBeenCalledWith('./?sessie=tabblad')
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })

  it('een gewone pageshow doet niets', async () => {
    const wipe = vi.fn(async () => ({ ok: true, failed: [] }))
    render(<Probe enabled hasUnsavedWork={false} leaving={{ current: false }} knownDatabases={DBS} wipe={wipe} navigate={vi.fn()} />)
    act(() => {
      window.dispatchEvent(pageEvent('pageshow', false))
    })
    expect(wipe).not.toHaveBeenCalled()
  })

  it('pagehide naar de bfcache haalt het document uit de DOM; zonder persisted niet', () => {
    document.body.innerHTML = '<div id="root"><p>Fictief kind</p></div>'
    render(<Probe enabled hasUnsavedWork={false} leaving={{ current: false }} knownDatabases={DBS} navigate={vi.fn()} />)
    act(() => {
      window.dispatchEvent(pageEvent('pagehide', false))
    })
    expect(document.getElementById('root')?.textContent).toBe('Fictief kind')
    act(() => {
      window.dispatchEvent(pageEvent('pagehide', true))
    })
    expect(document.getElementById('root')?.textContent).toBe('')
  })

  it('beforeunload vraagt bevestiging bij werk dat niet bewaard is, behalve als de app zelf vertrekt', () => {
    const leaving = { current: false }
    render(<Probe enabled hasUnsavedWork leaving={leaving} knownDatabases={DBS} navigate={vi.fn()} />)
    const e1 = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e1)
    expect(e1.defaultPrevented).toBe(true)
    leaving.current = true
    const e2 = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e2)
    expect(e2.defaultPrevented).toBe(false)
  })

  it('uit (personal): geen listeners', () => {
    const wipe = vi.fn(async () => ({ ok: true, failed: [] }))
    render(<Probe enabled={false} hasUnsavedWork leaving={{ current: false }} knownDatabases={DBS} wipe={wipe} navigate={vi.fn()} />)
    act(() => {
      window.dispatchEvent(pageEvent('pageshow', true))
    })
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    expect(wipe).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(false)
  })
})

describe('useIdleWipe', () => {
  function Probe({ onExpire, onState }: { onExpire: () => void; onState: (s: ReturnType<typeof useIdleWipe>) => void }) {
    const s = useIdleWipe(true, 60_000, onExpire)
    useEffect(() => {
      onState(s)
    })
    return null
  }

  it('waarschuwt vooraf en roept onExpire na inactiviteit; "verder" verlengt', () => {
    vi.useFakeTimers()
    const onExpire = vi.fn()
    let state!: ReturnType<typeof useIdleWipe>
    render(<Probe onExpire={onExpire} onState={(s) => (state = s)} />)
    act(() => {
      vi.advanceTimersByTime(59_000)
    })
    expect(state.warningMsLeft).not.toBeNull()
    act(() => state.extend())
    expect(state.warningMsLeft).toBeNull()
    act(() => {
      vi.advanceTimersByTime(30_000)
    })
    expect(onExpire).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(state.warningMsLeft).toBeNull()
  })
})

describe('useLicenseSharedEscalation en useSessionEndedBroadcast', () => {
  const personal = { mode: 'personal' as const, idleTimeoutMs: 60_000, source: 'default' as const }

  it('een token die shared oplegt, escaleert één keer, met de databases van de app', async () => {
    watchIndexedDb()
    const escalate = vi.fn(async () => {})
    function Probe() {
      useLicenseSharedEscalation(personal, 'shared', { knownDatabases: DBS, escalate, openChannel: () => undefined })
      return null
    }
    render(<Probe />)
    expect(escalate).toHaveBeenCalledTimes(1)
    expect(escalate).toHaveBeenCalledWith({ announce: true })
  })

  it('"beëindigd" van een ander tabblad roept onEnded', () => {
    const channel: SessionChannel = { onmessage: null, postMessage: () => {}, close: () => {} }
    const onEnded = vi.fn()
    function Probe() {
      useSessionEndedBroadcast(true, onEnded, () => channel)
      return null
    }
    render(<Probe />)
    act(() => channel.onmessage?.(new MessageEvent('message', { data: { type: 'beeindigd' } })))
    act(() => channel.onmessage?.(new MessageEvent('message', { data: { type: 'iets', extra: 'Fictief' } })))
    expect(onEnded).toHaveBeenCalledTimes(1)
  })
})
