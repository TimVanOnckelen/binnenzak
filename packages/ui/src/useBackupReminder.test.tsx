// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { markChange, markExported, readBackupSince, type BackupStorageKind, type StorageLike } from '@binnenzak/core'
import { useBackupReminder } from './useBackupReminder'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const KEY = 'test_backup_since'
const DAY = 24 * 60 * 60 * 1000
const memory = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

/** Minimale renderHook: er is geen testing-library in dit project. */
function renderHook<P, R>(hook: (props: P) => R, initialProps: P) {
  const result = { current: undefined as unknown as R }
  const root = createRoot(document.createElement('div'))
  mounted.push(root)
  function Probe({ props }: { props: P }) {
    result.current = hook(props)
    return null
  }
  act(() => root.render(<Probe props={initialProps} />))
  return { result, rerender: (props: P) => act(() => root.render(<Probe props={props} />)) }
}
const mounted: ReturnType<typeof createRoot>[] = []

describe('useBackupReminder', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    mounted.splice(0).forEach((r) => act(() => r.unmount()))
    vi.useRealTimers()
  })
  const setup = (opts: { storage?: StorageLike; kind?: BackupStorageKind; enabled?: boolean } = {}) => {
    const storage = opts.storage ?? memory()
    const clock = { t: 100 * DAY }
    const hook = renderHook(
      (props: { plan: object }) =>
        useBackupReminder({ storageKey: KEY, enabled: opts.enabled ?? true, storage, storageKind: opts.kind ?? 'local', plan: props.plan, now: () => clock.t }),
      { plan: {} },
    )
    return { storage: storage as ReturnType<typeof memory>, clock, hook }
  }
  const change = (hook: ReturnType<typeof setup>['hook']) => hook.rerender({ plan: {} })

  it('verschijnt na 7 dagen met wijzigingen en verdwijnt na een back-up', () => {
    const { clock, hook } = setup()
    expect(hook.result.current.due).toBe(false)
    change(hook)
    clock.t += 7 * DAY
    change(hook) // nog een wijziging: het eerste tijdstip blijft gelden
    expect(hook.result.current.due).toBe(true)
    act(() => hook.result.current.exported())
    expect(hook.result.current.due).toBe(false)
    clock.t += 30 * DAY
    change(hook)
    expect(hook.result.current.due).toBe(false)
  })

  it('verschijnt niet voor 7 dagen', () => {
    const { clock, hook } = setup()
    change(hook)
    clock.t += 7 * DAY - 1
    change(hook)
    expect(hook.result.current.due).toBe(false)
  })

  it('verschijnt niet bij een tijdstip in de toekomst', () => {
    const { storage, clock } = setup()
    markChange(storage, KEY, clock.t + 30 * DAY)
    const again = renderHook(() => useBackupReminder({ storageKey: KEY, enabled: true, storage, storageKind: 'local', plan: {}, now: () => clock.t }), {})
    expect(again.result.current.due).toBe(false)
  })

  it('onthoudt het tijdstip over een herstart heen', () => {
    const { storage, clock } = setup()
    markChange(storage, KEY, clock.t - 8 * DAY)
    const again = renderHook(() => useBackupReminder({ storageKey: KEY, enabled: true, storage, storageKind: 'local', plan: {}, now: () => clock.t }), {})
    expect(again.result.current.due).toBe(true)
  })

  it('houdt de herinnering bij een wijziging tijdens de back-up', () => {
    const { storage, clock, hook } = setup()
    change(hook)
    const snapshotAt = clock.t
    clock.t += 5000 // het bewaren duurt even; ondertussen wijzigt het plan
    change(hook)
    act(() => hook.result.current.exported(snapshotAt))
    expect(readBackupSince(storage, KEY)).toBe(clock.t)
  })

  it('wist het tijdstip als er na de momentopname niets meer wijzigde', () => {
    const { storage, clock, hook } = setup()
    change(hook)
    clock.t += 5000
    act(() => hook.result.current.exported(clock.t - 1000))
    expect(readBackupSince(storage, KEY)).toBeNull()
  })

  it('begint na alles wissen niet opnieuw te tellen voor het lege plan', () => {
    const { storage, clock, hook } = setup()
    change(hook)
    expect(readBackupSince(storage, KEY)).not.toBeNull()
    // Zoals de app: eerst reset, dan wist de store de sleutel en zet hij een nieuw, leeg plan.
    act(() => hook.result.current.reset())
    markExported(storage, KEY)
    change(hook)
    expect(storage.data.size).toBe(0)
    clock.t += 30 * DAY
    act(() => vi.advanceTimersByTime(60 * 60 * 1000))
    expect(hook.result.current.due).toBe(false)
    // Een echte wijziging daarna telt wel weer.
    change(hook)
    expect(readBackupSince(storage, KEY)).toBe(clock.t)
  })

  it('doet niets bij cloudopslag of als hij uit staat', () => {
    for (const opts of [{ kind: 'cloud' as const }, { enabled: false }]) {
      const { storage, clock, hook } = setup(opts)
      change(hook)
      clock.t += 30 * DAY
      change(hook)
      expect(hook.result.current.due).toBe(false)
      expect(storage.data.size).toBe(0)
    }
  })
})
