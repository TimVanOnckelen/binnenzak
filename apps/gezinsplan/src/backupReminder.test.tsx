import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Minimale renderHook: er is geen testing-library in dit project. */
function renderHook<P, R>(hook: (props: P) => R, { initialProps }: { initialProps: P }) {
  const result = { current: undefined as unknown as R }
  const root = createRoot(document.createElement('div'))
  function Probe({ props }: { props: P }) {
    result.current = hook(props)
    return null
  }
  act(() => root.render(<Probe props={initialProps} />))
  return { result, rerender: (props: P) => act(() => root.render(<Probe props={props} />)) }
}
import {
  BACKUP_INTERVAL_MS,
  BACKUP_SINCE_KEY,
  isReminderDue,
  markChange,
  markExported,
  readBackupSince,
  useBackupReminder,
  type BackupStorageKind,
} from './backupReminder'
import { LOCAL_STORAGE_KEYS, NO_STORAGE } from './usePlanStore'
import type { StorageLike } from './format/storageMigration'

const memory = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}
const DAY = 24 * 60 * 60 * 1000

describe('isReminderDue', () => {
  it('toont pas na 7 dagen', () => {
    expect(isReminderDue(1000, 1000 + BACKUP_INTERVAL_MS - 1, 'local')).toBe(false)
    expect(isReminderDue(1000, 1000 + BACKUP_INTERVAL_MS, 'local')).toBe(true)
  })
  it('toont niets zonder wijzigingen, bij cloudopslag of bij een klok in het verleden', () => {
    expect(isReminderDue(null, 10 * BACKUP_INTERVAL_MS, 'local')).toBe(false)
    expect(isReminderDue(0, 10 * BACKUP_INTERVAL_MS, 'cloud')).toBe(false)
    expect(isReminderDue(5000, 1000, 'local')).toBe(false)
  })
})

describe('opslag van het tijdstip', () => {
  it('bewaart alleen het eerste tijdstip en wist het na een back-up', () => {
    const s = memory()
    markChange(s, 100)
    markChange(s, 900)
    expect(readBackupSince(s)).toBe(100)
    markExported(s)
    expect(readBackupSince(s)).toBeNull()
  })
  it('bewaart enkel een getal, geen inhoud', () => {
    const s = memory()
    markChange(s, 123456)
    expect([...s.data.entries()]).toEqual([[BACKUP_SINCE_KEY, '123456']])
  })
  it('negeert een kapotte waarde en een opslag die gooit', () => {
    const s = memory()
    s.setItem(BACKUP_SINCE_KEY, 'abc')
    expect(readBackupSince(s)).toBeNull()
    const kapot: StorageLike = {
      getItem: () => { throw new Error('x') },
      setItem: () => { throw new Error('x') },
      removeItem: () => { throw new Error('x') },
    }
    expect(() => markChange(kapot, 1)).not.toThrow()
    expect(() => markExported(kapot)).not.toThrow()
  })
  it('staat in de lijst die in de cookieverklaring en bij het wissen gebruikt wordt', () => {
    expect(LOCAL_STORAGE_KEYS).toContain(BACKUP_SINCE_KEY)
  })
})

describe('useBackupReminder', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const setup = (opts: { storage?: StorageLike; kind?: BackupStorageKind; enabled?: boolean } = {}) => {
    const storage = opts.storage ?? memory()
    const clock = { t: 100 * DAY }
    const hook = renderHook(
      (props: { plan: object }) =>
        useBackupReminder({ enabled: opts.enabled ?? true, storage, storageKind: opts.kind ?? 'local', plan: props.plan, now: () => clock.t }),
      { initialProps: { plan: {} } },
    )
    return { storage, clock, hook }
  }
  const change = (hook: ReturnType<typeof setup>['hook']) => hook.rerender({ plan: {} })

  it('verschijnt na 7 dagen met wijzigingen en verdwijnt na een export', () => {
    const { clock, hook } = setup()
    expect(hook.result.current.due).toBe(false)
    change(hook)
    clock.t += 7 * DAY
    change(hook) // nog een wijziging: het eerste tijdstip blijft gelden
    expect(hook.result.current.due).toBe(true)
    act(() => hook.result.current.exported())
    expect(hook.result.current.due).toBe(false)
    clock.t += 30 * DAY
    hook.rerender({ plan: {} })
    expect(hook.result.current.due).toBe(false)
  })

  it('houdt de herinnering bij een wijziging na het tijdstip van de momentopname', () => {
    const { storage, clock, hook } = setup()
    change(hook)
    const snapshotAt = clock.t
    clock.t += 5000 // het bewaren duurt even; ondertussen wijzigt het plan
    change(hook)
    act(() => hook.result.current.exported(snapshotAt))
    expect(readBackupSince(storage)).toBe(clock.t)
  })

  it('wist het tijdstip als er na de momentopname niets meer wijzigde', () => {
    const { storage, clock, hook } = setup()
    change(hook)
    clock.t += 5000
    act(() => hook.result.current.exported(clock.t - 1000))
    expect(readBackupSince(storage)).toBeNull()
  })

  it('verschijnt niet voor 7 dagen en niet zonder wijziging', () => {
    const { clock, hook } = setup()
    clock.t += 30 * DAY
    hook.rerender({ plan: {} })
    // Deze rerender is zelf de eerste wijziging: nog geen 7 dagen geleden.
    expect(hook.result.current.due).toBe(false)
  })

  it('onthoudt het tijdstip over een herstart heen', () => {
    const { storage, clock } = setup()
    markChange(storage, clock.t - 8 * DAY)
    const again = renderHook(() => useBackupReminder({ enabled: true, storage, storageKind: 'local', plan: {}, now: () => clock.t }), { initialProps: {} })
    expect(again.result.current.due).toBe(true)
  })

  it('verschijnt niet bij cloudopslag en schrijft dan niets', () => {
    const { storage, clock, hook } = setup({ kind: 'cloud' })
    change(hook)
    clock.t += 30 * DAY
    change(hook)
    expect(hook.result.current.due).toBe(false)
    expect((storage as ReturnType<typeof memory>).data.size).toBe(0)
  })

  it('verschijnt niet als hij uit staat (gedeeld toestel, laden, alleen-lezen)', () => {
    const { storage, hook } = setup({ enabled: false })
    change(hook)
    expect(hook.result.current.due).toBe(false)
    expect((storage as ReturnType<typeof memory>).data.size).toBe(0)
  })

  it('begint na alles wissen niet opnieuw te tellen voor het lege plan', () => {
    const { storage, clock, hook } = setup()
    change(hook)
    expect(readBackupSince(storage)).not.toBeNull()
    // Zoals App: eerst reset, dan wist de store de sleutel en zet hij een nieuw, leeg plan.
    act(() => hook.result.current.reset())
    markExported(storage)
    hook.rerender({ plan: {} })
    expect((storage as ReturnType<typeof memory>).data.size).toBe(0)
    clock.t += 30 * DAY
    act(() => vi.advanceTimersByTime(60 * 60 * 1000))
    expect(hook.result.current.due).toBe(false)
    // Een echte wijziging daarna telt wel weer.
    change(hook)
    expect(readBackupSince(storage)).toBe(clock.t)
  })

  it('schrijft niets in de opslag van de modus shared', () => {
    const { hook } = setup({ storage: NO_STORAGE, enabled: false })
    change(hook)
    expect(hook.result.current.due).toBe(false)
  })
})
