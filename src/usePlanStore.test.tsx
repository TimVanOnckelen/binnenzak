import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { usePlanStore } from './usePlanStore'

type Store = ReturnType<typeof usePlanStore>

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => {
  act(() => root?.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

function Probe({ onStore }: { onStore: (s: Store) => void }) {
  const store = usePlanStore()
  useEffect(() => {
    onStore(store)
  })
  return null
}

function mount() {
  const ref: { current?: Store } = {}
  root = createRoot(document.createElement('div'))
  act(() => root!.render(<Probe onStore={(s) => { ref.current = s }} />))
  return ref
}

const SECRET = 'Geheime naam'

describe('usePlanStore: grootte en autosave (#4)', () => {
  it('meet de grootte van het plan bij het automatisch bewaren', () => {
    const store = mount()
    act(() => store.current!.update((d) => { d.familyMember.name = SECRET }))
    act(() => { vi.advanceTimersByTime(700) })
    const saved = localStorage.getItem('gezinsplan_autosave')!
    expect(store.current!.planBytes).toBe(new TextEncoder().encode(saved).length)
    expect(store.current!.saveError).toBeNull()
  })

  it('meldt een mislukte autosave en logt alleen het fouttype, geen inhoud', () => {
    const store = mount()
    act(() => { vi.advanceTimersByTime(700) })
    expect(store.current!.savedAt).not.toBeNull()
    const quota = new DOMException(`vol: ${SECRET}`, 'QuotaExceededError')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw quota })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    act(() => store.current!.update((d) => { d.familyMember.name = SECRET }))
    act(() => { vi.advanceTimersByTime(700) })
    expect(store.current!.saveError).toBe('QuotaExceededError')
    // Niet langer beweren dat het plan op dit toestel bewaard is.
    expect(store.current!.savedAt).toBeNull()
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    expect(log.mock.calls.flat()).not.toContain(quota)
  })

  it('meldt hoeveel externe afbeeldingen uit een oude autosave verwijderd werden', () => {
    localStorage.setItem(
      'gezinsplan_autosave',
      JSON.stringify({
        id: 'p',
        familyMember: { id: 'm', name: 'x', photo: 'https://tracker.example/f.jpg' },
        aspects: [{ id: 'a', title: 'T', color: '#000000', details: [{ id: 'd', content: '<img src="https://tracker.example/p.png">' }] }],
      }),
    )
    const store = mount()
    expect(store.current!.loadRemovedImages).toBe(2)
    expect(JSON.stringify(store.current!.plan)).not.toContain('tracker.example')
  })

  it('logt bij een kapotte autosave geen stuk van de inhoud', () => {
    localStorage.setItem('gezinsplan_autosave', `{"naam": "${SECRET}"`)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = mount()
    expect(store.current!.plan.familyMember.name).toBe('')
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })
})
