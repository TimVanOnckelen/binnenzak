import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryConnector } from '@binnenzak/connectors'
import { usePlanStore } from './usePlanStore'
import { newAspect } from './model'
import { buildDiagnose, clearRecordedErrors, logError, logErrorCode, recentErrors } from './diagnose'

/*
 * Echte privacytest (#30, B-16, ADR-0001): met een volledig gevuld plan open, en fouten die dat
 * plan in naam, boodschap, code of eigenschappen dragen, mag het rapport niets uit het plan bevatten.
 */

type Store = ReturnType<typeof usePlanStore>
const KIND = 'Noor Peeters'
const MAIL = 'noor@example.be'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
let root: Root | undefined
beforeEach(() => {
  localStorage.clear()
  clearRecordedErrors()
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

/** Alle stringwaarden (en sleutels) in een waarde, recursief. */
function walk(value: unknown, strings: Set<string>, keys: Set<string>, seen = new Set<unknown>()) {
  if (typeof value === 'string') strings.add(value)
  else if (value && typeof value === 'object' && !seen.has(value)) {
    seen.add(value)
    if (value instanceof Date) strings.add(value.toISOString())
    for (const [k, v] of Object.entries(value)) {
      if (!Array.isArray(value)) keys.add(k)
      walk(v, strings, keys, seen)
    }
  }
}

/** Vaste koppen van het rapport; alleen woorden hieruit mogen samenvallen met een veldnaam. */
const TOEGELATEN_KOPPEN = ['Gezinsplan diagnose (zonder inhoud)', 'Gemaakt', 'App', 'Browser', 'Besturingssysteem', 'Connector', 'Licentie', 'Toestelmodus', 'Passkey-PRF', 'File System Access', 'Laatste fouten']

describe('diagnoserapport bevat niets uit het plan (#30, B-16)', () => {
  it('geen waarde en geen veldnaam van een gevuld plan, ook niet via fouten', async () => {
    const conn = createMemoryConnector()
    const ref: { current?: Store } = {}
    function Probe() {
      const store = usePlanStore(conn, localStorage, {})
      useEffect(() => {
        ref.current = store
      })
      return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(<Probe />))
    await act(async () => {})
    const store = () => ref.current!

    act(() => store().setAuthor('Begeleider Sofie Janssens'))
    act(() =>
      store().update((d) => {
        d.familyMember.name = KIND
        d.familyMember.photo = 'data:image/png;base64,QUJDREVGR0hJSktMTU5PUA=='
        const wonen = newAspect('Wonen en thuis', '#aabbcc', ['Mama Griet belt elke dinsdag', 'Slaapt slecht sinds de verhuizing'])
        wonen.details[0].sections = [{ id: 's1', title: 'Afspraak met school', content: `Mail naar ${MAIL} over pesten` }]
        wonen.details[1].startNewRow = false
        wonen.x = 120
        wonen.y = 80
        wonen.width = 300
        wonen.height = 200
        wonen.subAspects = [newAspect('Gedrag', '#112233', ['Slaat de deur dicht bij stress'])]
        const netwerk = newAspect('Netwerk', '#445566', ['Oma Rita Peeters', 'Huisarts dokter Vermeulen', 'Buddy Tom De Smet, +32 000 12 34 56'])
        d.aspects = [wonen, netwerk]
      }),
    )
    act(() => store().addComment(store().plan.aspects[0].id, `Vraag aan ${KIND}: is ${MAIL} correct?`))
    await act(async () => { await vi.advanceTimersByTimeAsync(700) })

    // Een mislukte autosave met het plan in de fout, via de echte store.
    vi.spyOn(conn, 'save').mockRejectedValue(Object.assign(new Error(`${KIND} ${MAIL}`), { name: KIND }))
    act(() => store().update((d) => { d.aspects[1].title = 'Netwerk Oma Rita' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(700) })

    // Fouten met het plan in naam, boodschap, code, stack en eigenschappen.
    const plan = store().plan
    const metPlan = Object.assign(new Error(JSON.stringify(plan)), { name: 'Noor Peeters', code: MAIL, title: 'Wonen en thuis', plan, stack: `Error: ${KIND}\n  at ${MAIL}` })
    logError('Bewaren als bestand mislukt', metPlan)
    logError('Openen mislukt', new Error(JSON.stringify(store().documentMeta)))
    logError('Wissen mislukt', { name: plan.aspects[1].details[2].content, message: KIND })
    logErrorCode('Passkey mislukt', KIND)
    logErrorCode('Ontgrendelen mislukt', 'title')
    expect(recentErrors().length).toBeGreaterThanOrEqual(5)

    const report = buildDiagnose({
      version: '1.0.0',
      build: 'abcdef1',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0.0.0 Safari/537.36',
      connector: 'indexeddb',
      license: { kind: 'gratis' },
      deviceMode: 'personal',
      prf: null,
      fileSystemAccess: false,
      errors: recentErrors(),
      now: new Date('2026-12-15T10:00:00Z'),
    })

    // Alles wat het model toelaat: planwaarden, opmerkingen, geschiedenis, auteur en sleutels.
    const strings = new Set<string>()
    const keys = new Set<string>()
    walk(store().plan, strings, keys)
    walk(store().documentMeta, strings, keys)
    walk(store().comments, strings, keys)
    walk(store().fileHistory, strings, keys)
    walk(store().author, strings, keys)
    for (const verwacht of [KIND, MAIL, 'Wonen en thuis', 'Oma Rita Peeters', 'Slaat de deur dicht bij stress', 'Begeleider Sofie Janssens']) {
      expect(strings.has(verwacht) || [...strings].some((s) => s.includes(verwacht))).toBe(true)
    }
    const lc = report.toLowerCase()
    const gelekt = [...strings].filter((s) => s.length >= 3 && lc.includes(s.toLowerCase()))
    expect(gelekt).toEqual([])
    // Ook losse woorden uit de inhoud (namen, e-mailadressen) komen niet voor.
    for (const woord of ['Noor', 'Peeters', 'example', 'Rita', 'Vermeulen', 'Griet', 'Sofie', 'Janssens']) expect(report).not.toContain(woord)

    // Veldnamen: alleen als woord van een toegelaten vaste kop.
    const toegelaten = new Set(TOEGELATEN_KOPPEN.flatMap((k) => k.toLowerCase().split(/[^a-z0-9]+/)))
    const woorden = new Set(report.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
    const veldnamen = [...keys].filter((k) => !toegelaten.has(k.toLowerCase()))
    expect(veldnamen.length).toBeGreaterThan(10)
    expect(veldnamen.filter((k) => woorden.has(k.toLowerCase()))).toEqual([])
    // En de koppen die er wel staan zijn precies de vaste lijst.
    const koppen = report.split('\n').filter((l) => !l.startsWith('  ')).map((l) => l.split(':')[0].replace(/ \(\d+\)$/, ''))
    for (const kop of koppen) expect(TOEGELATEN_KOPPEN).toContain(kop)

    // En de console kreeg nooit het plan of het Error-object.
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls)
    for (const s of strings) if (s.length >= 3) expect(logged.toLowerCase()).not.toContain(s.toLowerCase())
    expect(vi.mocked(console.error).mock.calls.flat()).not.toContain(metPlan)
  })
})
