import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { STORAGE_KEYS, usePlanStore } from './usePlanStore'
import { openText } from './format/gezinsplan'
import { emptyPlan } from './model'
import { fixture } from '../../../packages/core/src/testkit'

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
    const saved = localStorage.getItem('gezinsplan_document')!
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

describe('usePlanStore: bestandsformaat .binnenzak (#10)', () => {
  const TEXT_99 = fixture('toekomst/schema-99.binnenzak').text

  it('migreert bij de eerste start het oude plan eenmalig naar gezinsplan_document', () => {
    localStorage.setItem('gezinsplan_autosave', fixture('import/autosave.json').text)
    const store = mount()
    expect(store.current!.plan.familyMember.name).toBe('Sam')
    expect(localStorage.getItem('gezinsplan_autosave')).toBeNull()
    expect(JSON.parse(localStorage.getItem('gezinsplan_document')!)).toMatchObject({ app: 'gezinsplan', schemaVersion: 2 })
  })

  it('§11.7 een plan met schemaVersion 99 is alleen-lezen en de store schrijft niets naar localStorage', () => {
    const store = mount()
    act(() => { vi.advanceTimersByTime(700) })
    const before = localStorage.getItem('gezinsplan_document')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const opened = openText(TEXT_99)
    act(() => store.current!.openReadOnly(opened.plan))
    expect(store.current!.readOnly).toBe(true)
    expect(store.current!.plan.familyMember.name).toBe('Sam')
    act(() => store.current!.update((d) => { d.familyMember.name = SECRET }))
    act(() => store.current!.undo())
    act(() => { vi.advanceTimersByTime(2000) })
    expect(store.current!.plan.familyMember.name).toBe('Sam')
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.getItem('gezinsplan_document')).toBe(before)
    // Terug naar het eigen plan, dat niet gewijzigd is.
    act(() => store.current!.closeReadOnly())
    expect(store.current!.readOnly).toBe(false)
    expect(store.current!.plan.familyMember.name).toBe('')
  })

  it('een nieuwer document in de opslag wordt getoond en nooit overschreven, tot de gebruiker wist', () => {
    localStorage.setItem('gezinsplan_document', TEXT_99)
    const store = mount()
    expect(store.current!.readOnly).toBe(true)
    expect(store.current!.autosaveBlocked).toBe('nieuwere-payload')
    act(() => store.current!.replace(emptyPlan()))
    act(() => store.current!.update((d) => { d.familyMember.name = SECRET }))
    act(() => { vi.advanceTimersByTime(2000) })
    expect(localStorage.getItem('gezinsplan_document')).toBe(TEXT_99)
    act(() => store.current!.wipe())
    expect(store.current!.autosaveBlocked).toBeNull()
    expect(localStorage.getItem('gezinsplan_document')).toBeNull()
  })

  it('bewaart onbekende velden van een geopend bestand bij autosave en bij bewaren als bestand', () => {
    const store = mount()
    const opened = openText(fixture('geldig/onbekende-velden.binnenzak').text)
    act(() => store.current!.replace(opened.plan, opened.meta))
    act(() => store.current!.update((d) => { d.familyMember.name = 'Ander' }))
    act(() => { vi.advanceTimersByTime(700) })
    for (const text of [localStorage.getItem('gezinsplan_document')!, store.current!.fileText()]) {
      const env = JSON.parse(text)
      expect(env.toekomstVeld).toEqual({ niveau: 'envelop' })
      expect(env.payload.aspects[0].toekomstVeld).toBe('aspect')
      expect(env.comments).toHaveLength(1)
      expect(env.payload.familyMember.name).toBe('Ander')
    }
    // Een nieuw plan is een nieuw document: niets van het vorige reist mee.
    act(() => store.current!.replace(emptyPlan()))
    expect(store.current!.fileText()).not.toContain('toekomstVeld')
    // Ongedaan maken brengt het document met zijn eigen velden terug.
    act(() => store.current!.undo())
    expect(store.current!.fileText()).toContain('toekomstVeld')
  })

  it('wissen verwijdert ook de oude sleutel', () => {
    const store = mount()
    localStorage.setItem('gezinsplan_autosave', '{}')
    act(() => store.current!.wipe())
    expect(localStorage.getItem('gezinsplan_autosave')).toBeNull()
    expect(STORAGE_KEYS).toContain('gezinsplan_document')
    expect(STORAGE_KEYS).not.toContain('gezinsplan_autosave')
  })
})
