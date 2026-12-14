import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryConnector, type LocalStore, type MemoryData } from '@binnenzak/connectors'
import { ENCRYPTED_ORIGIN_KEY, IDB_DATABASES, LOCAL_STORAGE_KEYS, usePlanStore } from './usePlanStore'
import { openText } from './format/gezinsplan'
import { CURRENT_KEY, MIGRATED_KEY } from './format/storageMigration'
import { emptyPlan } from './model'
import { fixture } from '../../../packages/core/src/testkit'

type Store = ReturnType<typeof usePlanStore>

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
/** Extra roots voor een tweede "tabblad" in dezelfde test. */
const extraRoots: Root[] = []
beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  for (const r of extraRoots.splice(0)) act(() => r.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
})

const newData = (): MemoryData => ({ documents: new Map(), backups: [], meta: new Map() })

function Probe({ onStore, conn }: { onStore: (s: Store) => void; conn: LocalStore }) {
  const store = usePlanStore(conn, localStorage)
  useEffect(() => {
    onStore(store)
  })
  return null
}

/** Mount met een eigen memory-connector, en wacht tot de start klaar is. */
async function mount(conn: LocalStore = createMemoryConnector()) {
  const ref: { current?: Store } = {}
  const r = createRoot(document.createElement('div'))
  if (root) extraRoots.push(r)
  else root = r
  await act(async () => r.render(<Probe conn={conn} onStore={(s) => { ref.current = s }} />))
  await act(async () => {})
  return { store: ref as { current: Store }, conn }
}

/** Laat de debounce van de autosave aflopen en wacht op de opslag. */
const flush = (ms = 700) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

async function storedText(conn: LocalStore): Promise<string | undefined> {
  const id = await conn.getMeta(CURRENT_KEY)
  if (typeof id !== 'string') return undefined
  return (await conn.open({ connector: conn.id, id, name: '', etag: '' })).text
}

const SECRET = 'Geheime naam'

describe('usePlanStore: grootte en autosave (#4)', () => {
  it('meet de grootte van het plan bij het automatisch bewaren', async () => {
    const { store, conn } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush()
    const saved = (await storedText(conn))!
    expect(store.current.planBytes).toBe(new TextEncoder().encode(saved).length)
    expect(store.current.saveError).toBeNull()
    expect(store.current.savedAt).not.toBeNull()
  })

  it('meldt een mislukte autosave en logt alleen het fouttype, geen inhoud', async () => {
    const { store, conn } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = 'eerst' }))
    await flush()
    expect(store.current.savedAt).not.toBeNull()
    const quota = new DOMException(`vol: ${SECRET}`, 'QuotaExceededError')
    vi.spyOn(conn, 'save').mockRejectedValue(quota)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush()
    expect(store.current.saveError).toBe('QuotaExceededError')
    // Niet langer beweren dat het plan op dit toestel bewaard is.
    expect(store.current.savedAt).toBeNull()
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    expect(log.mock.calls.flat()).not.toContain(quota)
  })

  it('meldt hoeveel externe afbeeldingen uit een oude autosave verwijderd werden', async () => {
    localStorage.setItem(
      'gezinsplan_autosave',
      JSON.stringify({
        id: 'p',
        familyMember: { id: 'm', name: 'x', photo: 'https://tracker.example/f.jpg' },
        aspects: [{ id: 'a', title: 'T', color: '#000000', details: [{ id: 'd', content: '<img src="https://tracker.example/p.png">' }] }],
      }),
    )
    const { store, conn } = await mount()
    expect(store.current.loadRemovedImages).toBe(2)
    expect(JSON.stringify(store.current.plan)).not.toContain('tracker.example')
    expect(await storedText(conn)).not.toContain('tracker.example')
  })

  it('logt bij een kapotte autosave geen stuk van de inhoud, en bewaart ze als back-up', async () => {
    const broken = `{"naam": "${SECRET}"`
    localStorage.setItem('gezinsplan_autosave', broken)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store, conn } = await mount()
    expect(store.current.plan.familyMember.name).toBe('')
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    expect(store.current.recovered).toEqual([{ id: expect.any(Number), text: broken, reason: 'geen-json' }])
    expect((await conn.listBackups()).map((b) => b.text)).toEqual([broken])
  })
})

describe('usePlanStore: bestandsformaat .binnenzak (#10)', () => {
  const TEXT_99 = fixture('toekomst/schema-99.binnenzak').text

  it('migreert bij de eerste start het oude plan eenmalig naar IndexedDB en wist localStorage', async () => {
    localStorage.setItem('gezinsplan_autosave', fixture('import/autosave.json').text)
    const { store, conn } = await mount()
    expect(store.current.plan.familyMember.name).toBe('Sam')
    expect(localStorage.length).toBe(0)
    expect(JSON.parse((await storedText(conn))!)).toMatchObject({ app: 'gezinsplan', schemaVersion: 2 })
  })

  it('§11.7 een plan met schemaVersion 99 is alleen-lezen en de store schrijft niets', async () => {
    const { store, conn } = await mount()
    const save = vi.spyOn(conn, 'save')
    const saveAtomic = vi.spyOn(conn, 'saveAtomic')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const opened = openText(TEXT_99)
    act(() => store.current.openReadOnly(opened.plan))
    expect(store.current.readOnly).toBe(true)
    expect(store.current.plan.familyMember.name).toBe('Sam')
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    act(() => store.current.undo())
    await flush(2000)
    expect(store.current.plan.familyMember.name).toBe('Sam')
    expect(save).not.toHaveBeenCalled()
    expect(saveAtomic).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    // Terug naar het eigen plan, dat niet gewijzigd is.
    act(() => store.current.closeReadOnly())
    expect(store.current.readOnly).toBe(false)
    expect(store.current.plan.familyMember.name).toBe('')
  })

  it('een nieuwer document in de opslag wordt getoond en nooit overschreven, tot de gebruiker wist', async () => {
    const conn = createMemoryConnector()
    await conn.saveAtomic(TEXT_99, { id: 'doc', name: 'gezinsplan' }, { meta: { [CURRENT_KEY]: 'doc', [MIGRATED_KEY]: true } })
    const { store } = await mount(conn)
    expect(store.current.readOnly).toBe(true)
    expect(store.current.autosaveBlocked).toBe('nieuwere-payload')
    act(() => store.current.replace(emptyPlan()))
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush(2000)
    expect(await storedText(conn)).toBe(TEXT_99)
    await act(() => store.current.wipe())
    expect(store.current.autosaveBlocked).toBeNull()
    expect(await conn.list()).toEqual([])
  })

  it('bewaart onbekende velden van een geopend bestand bij autosave en bij bewaren als bestand', async () => {
    const { store, conn } = await mount()
    const opened = openText(fixture('geldig/onbekende-velden.binnenzak').text)
    act(() => store.current.replace(opened.plan, opened.meta))
    act(() => store.current.update((d) => { d.familyMember.name = 'Ander' }))
    await flush()
    for (const text of [(await storedText(conn))!, store.current.fileText()]) {
      const env = JSON.parse(text)
      expect(env.toekomstVeld).toEqual({ niveau: 'envelop' })
      expect(env.payload.aspects[0].toekomstVeld).toBe('aspect')
      expect(env.comments).toHaveLength(1)
      expect(env.payload.familyMember.name).toBe('Ander')
    }
    // Een nieuw plan is een nieuw document: niets van het vorige reist mee.
    act(() => store.current.replace(emptyPlan()))
    expect(store.current.fileText()).not.toContain('toekomstVeld')
    // Ongedaan maken brengt het document met zijn eigen velden terug.
    act(() => store.current.undo())
    expect(store.current.fileText()).toContain('toekomstVeld')
  })

  it('wissen verwijdert ook de oude sleutels uit localStorage', async () => {
    const { store } = await mount()
    localStorage.setItem('gezinsplan_autosave', '{}')
    localStorage.setItem('gezinsplan_document', '{}')
    await act(() => store.current.wipe())
    expect(localStorage.length).toBe(0)
    expect(LOCAL_STORAGE_KEYS).toEqual(['gezinsplan_page_size', 'gezinsplan_page_orientation'])
    expect(IDB_DATABASES).toEqual(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels'])
  })
})

describe('usePlanStore: IndexedDB en ifMatch (#11)', () => {
  it('loading → ready; tijdens loading is niets bewerkbaar en wordt niets bewaard', async () => {
    const conn = createMemoryConnector()
    await conn.saveAtomic(fixture('geldig/plan-v2.binnenzak').text, { id: 'doc', name: 'gezinsplan' }, {
      meta: { [CURRENT_KEY]: 'doc', [MIGRATED_KEY]: true },
    })
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const realGetMeta = conn.getMeta.bind(conn)
    vi.spyOn(conn, 'getMeta').mockImplementation(async (k) => {
      await gate
      return realGetMeta(k)
    })
    const save = vi.spyOn(conn, 'save')
    const saveAtomic = vi.spyOn(conn, 'saveAtomic')

    const ref: { current?: Store } = {}
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(<Probe conn={conn} onStore={(s) => { ref.current = s }} />))
    expect(ref.current!.status).toBe('loading')
    // Een gebruiker (of een editor) die toch iets stuurt: genegeerd.
    act(() => ref.current!.update((d) => { d.familyMember.name = SECRET }))
    act(() => ref.current!.replace(emptyPlan()))
    expect(ref.current!.canUndo).toBe(false)
    await flush(2000)
    expect(save).not.toHaveBeenCalled()
    expect(saveAtomic).not.toHaveBeenCalled()

    await act(async () => release())
    await act(async () => {})
    expect(ref.current!.status).toBe('ready')
    expect(ref.current!.plan.familyMember.name).toBe('Sam')
    // Geladen, niet gewijzigd: niet opnieuw schrijven.
    await flush(2000)
    expect(save).not.toHaveBeenCalled()
    expect(saveAtomic).not.toHaveBeenCalled()
  })

  it('de autosave bewaart met ifMatch = de etag van het geladen record', async () => {
    const conn = createMemoryConnector()
    const text = fixture('geldig/plan-v2.binnenzak').text
    const id = JSON.parse(text).id as string
    const first = await conn.saveAtomic(text, { id, name: 'gezinsplan' }, { meta: { [CURRENT_KEY]: id, [MIGRATED_KEY]: true } })
    const { store } = await mount(conn)
    expect(store.current.documentId).toBe(id)
    const save = vi.spyOn(conn, 'save')
    act(() => store.current.update((d) => { d.familyMember.name = 'Ander' }))
    await flush()
    expect(save).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ ifMatch: first.etag }))
    const etag1 = (await conn.list())[0].etag
    expect(etag1).not.toBe(first.etag)
    act(() => store.current.update((d) => { d.familyMember.name = 'Nog anders' }))
    await flush()
    expect(save).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ ifMatch: etag1 }))
  })

  it('een wijziging uit een ander tabblad zet de autosave uit, met een melding, zonder te overschrijven', async () => {
    const data = newData()
    const { store } = await mount(createMemoryConnector({ data }))
    act(() => store.current.update((d) => { d.familyMember.name = 'Tab A' }))
    await flush()
    // Tabblad B bewaart hetzelfde plan.
    const other = createMemoryConnector({ data })
    const [ref] = await other.list()
    const fromB = (await other.open(ref)).text.replace('Tab A', 'Tab B')
    await other.save(fromB, { ref, ifMatch: ref.etag })

    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush()
    expect(store.current.autosaveConflict).toBe(true)
    expect(store.current.savedAt).toBeNull()
    expect(await storedText(other)).toBe(fromB)
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    // En daarna probeert het ook niet meer.
    const save = vi.spyOn(other, 'save')
    act(() => store.current.update((d) => { d.familyMember.name = 'nog iets' }))
    await flush()
    expect(save).not.toHaveBeenCalled()
    expect(await storedText(other)).toBe(fromB)
  })

  it('replace met een nieuw id: het oude record verdwijnt pas na een geslaagde save', async () => {
    const { store, conn } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = 'Oud' }))
    await flush()
    const oldId = store.current.documentId
    act(() => store.current.replace(emptyPlan()))
    const newId = store.current.documentId
    expect(newId).not.toBe(oldId)
    // Vóór de autosave: het oude record staat er nog.
    expect((await conn.list()).map((r) => r.id)).toEqual([oldId])

    // Een mislukte save laat het oude record staan.
    vi.spyOn(conn, 'saveAtomic').mockRejectedValueOnce(new DOMException('x', 'QuotaExceededError'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await flush()
    expect((await conn.list()).map((r) => r.id)).toEqual([oldId])
    expect(await conn.getMeta(CURRENT_KEY)).toBe(oldId)

    act(() => store.current.update((d) => { d.familyMember.name = 'Nieuw' }))
    await flush()
    expect((await conn.list()).map((r) => r.id)).toEqual([newId])
    expect(await conn.getMeta(CURRENT_KEY)).toBe(newId)
    expect(JSON.parse((await storedText(conn))!).payload.familyMember.name).toBe('Nieuw')
  })

  it('twee tabbladen starten leeg: het tweede vervangt het plan van het eerste niet stil', async () => {
    const data = newData()
    const a = await mount(createMemoryConnector({ data }))
    const b = await mount(createMemoryConnector({ data }))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    act(() => a.store.current.update((d) => { d.familyMember.name = 'Plan A' }))
    await flush()
    const idA = a.store.current.documentId
    expect(await a.conn.getMeta(CURRENT_KEY)).toBe(idA)

    act(() => b.store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush()
    // B wist niet dat A intussen bewaarde: conflict, autosave uit, A blijft het plan op dit toestel.
    expect(b.store.current.autosaveConflict).toBe(true)
    expect(await a.conn.getMeta(CURRENT_KEY)).toBe(idA)
    expect((await a.conn.list()).map((r) => r.id)).toEqual([idA])
    expect(JSON.parse((await storedText(a.conn))!).payload.familyMember.name).toBe('Plan A')
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })

  it('nieuw plan in een tabblad met een verouderd beeld: conflict, geen wees-record', async () => {
    const data = newData()
    const seed = createMemoryConnector({ data })
    const first = await mount(seed)
    act(() => first.store.current.update((d) => { d.familyMember.name = 'Eerste' }))
    await flush()
    const b = await mount(createMemoryConnector({ data }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // Tabblad A kiest 'Nieuw plan' en bewaart: het eerste record verdwijnt.
    act(() => first.store.current.replace(emptyPlan()))
    act(() => first.store.current.update((d) => { d.familyMember.name = 'Plan A' }))
    await flush()
    const idA = first.store.current.documentId
    expect((await seed.list()).map((r) => r.id)).toEqual([idA])

    // Tabblad B (nog met het eerste plan geladen) kiest ook 'Nieuw plan'.
    act(() => b.store.current.replace(emptyPlan()))
    act(() => b.store.current.update((d) => { d.familyMember.name = 'Plan B' }))
    await flush()
    expect(b.store.current.autosaveConflict).toBe(true)
    expect(await seed.getMeta(CURRENT_KEY)).toBe(idA)
    expect((await seed.list()).map((r) => r.id)).toEqual([idA])
  })

  it('wipe maakt alles leeg: documenten, back-ups, meta en localStorage', async () => {
    localStorage.setItem('gezinsplan_autosave', '{kapot')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store, conn } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush()
    localStorage.setItem('gezinsplan_page_size', 'A3')
    expect((await conn.listBackups()).length).toBe(1)
    await act(() => store.current.wipe())
    expect(await conn.list()).toEqual([])
    expect(await conn.listBackups()).toEqual([])
    expect(await conn.getMeta(CURRENT_KEY)).toBeUndefined()
    expect(localStorage.length).toBe(0)
    expect(store.current.plan.familyMember.name).toBe('')
    expect(store.current.recovered).toEqual([])
    // Na het wissen schrijft de autosave het lege plan niet terug.
    await flush(2000)
    expect(await conn.list()).toEqual([])
  })

  it('wipe wacht op een lopende save, zodat die het plan niet terugzet', async () => {
    const { store, conn } = await mount()
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const real = conn.saveAtomic.bind(conn)
    vi.spyOn(conn, 'saveAtomic').mockImplementation(async (...args) => {
      await gate
      return real(...args)
    })
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush()
    const wiped = store.current.wipe()
    await act(async () => release())
    await act(() => wiped)
    expect(await conn.list()).toEqual([])
  })

  it('snelle opeenvolgende wijzigingen geven geen conflict met zichzelf', async () => {
    const { store, conn } = await mount()
    const real = { save: conn.save.bind(conn), saveAtomic: conn.saveAtomic.bind(conn) }
    // Elke save duurt langer dan de debounce: er staan dus saves in de rij.
    const slow = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => async (...a: A) => {
      await new Promise((r) => setTimeout(r, 1500))
      return fn(...a)
    }
    vi.spyOn(conn, 'save').mockImplementation(slow(real.save))
    vi.spyOn(conn, 'saveAtomic').mockImplementation(slow(real.saveAtomic))
    for (const n of ['a', 'b', 'c', 'd']) {
      act(() => store.current.update((d) => { d.familyMember.name = n }))
      await flush()
    }
    await flush(10_000)
    expect(store.current.autosaveConflict).toBe(false)
    expect(store.current.saveError).toBeNull()
    expect(JSON.parse((await storedText(conn))!).payload.familyMember.name).toBe('d')
    expect(await conn.list()).toHaveLength(1)
  })

  it('opvolgpunt #10: een kapot record gaat naar de back-ups en de volgende autosave overschrijft het niet', async () => {
    const conn = createMemoryConnector()
    const broken = `{"kapot": "${SECRET}"`
    await conn.saveAtomic(broken, { id: 'doc', name: 'gezinsplan' }, { meta: { [CURRENT_KEY]: 'doc', [MIGRATED_KEY]: true } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = await mount(conn)
    expect(store.current.recovered).toEqual([{ id: expect.any(Number), text: broken, reason: 'geen-json' }])
    expect(store.current.autosaveBlocked).toBeNull()
    act(() => store.current.update((d) => { d.familyMember.name = 'Nieuw plan' }))
    await flush()
    expect((await conn.listBackups()).map((b) => b.text)).toEqual([broken])
    expect((await conn.list()).map((r) => r.id)).toEqual([store.current.documentId])
  })

  it('een back-up blijft zichtbaar bij elke start tot de gebruiker ze verwijdert (geen verborgen kopie)', async () => {
    const data = newData()
    const conn = createMemoryConnector({ data })
    const broken = `{"kapot": "${SECRET}"`
    await conn.saveAtomic(broken, { id: 'doc', name: 'gezinsplan' }, { meta: { [CURRENT_KEY]: 'doc', [MIGRATED_KEY]: true } })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await mount(conn)
    act(() => root?.unmount())
    root = undefined
    // Een volgende start (herladen): de kopie wordt opnieuw getoond.
    const { store } = await mount(createMemoryConnector({ data }))
    expect(store.current.recovered).toEqual([expect.objectContaining({ text: broken, reason: 'geen-json' })])
    await act(() => store.current.deleteRecovered(store.current.recovered[0]))
    expect(store.current.recovered).toEqual([])
    expect(await conn.listBackups()).toEqual([])
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })

  it('kapot record dat niet verplaatst kan worden: autosave blijft uit', async () => {
    const conn = createMemoryConnector()
    const broken = `{"kapot"`
    await conn.saveAtomic(broken, { id: 'doc', name: 'gezinsplan' }, { meta: { [CURRENT_KEY]: 'doc', [MIGRATED_KEY]: true } })
    vi.spyOn(conn, 'moveToBackup').mockRejectedValue(new DOMException('x', 'QuotaExceededError'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = await mount(conn)
    expect(store.current.autosaveBlocked).toBe('ongeldig')
    act(() => store.current.update((d) => { d.familyMember.name = 'Nieuw' }))
    await flush(2000)
    expect(await storedText(conn)).toBe(broken)
  })

  it('IndexedDB niet bruikbaar (privémodus): autosave uit, met de foutnaam', async () => {
    const conn = createMemoryConnector()
    vi.spyOn(conn, 'getMeta').mockRejectedValue(new DOMException(SECRET, 'InvalidStateError'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = await mount(conn)
    expect(store.current.status).toBe('ready')
    expect(store.current.storageUnavailable).toBe('InvalidStateError')
    expect(store.current.saveError).toBe('InvalidStateError')
    const save = vi.spyOn(conn, 'saveAtomic')
    act(() => store.current.update((d) => { d.familyMember.name = 'x' }))
    await flush(2000)
    expect(save).not.toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })
})

describe('usePlanStore: herkomst uit een versleuteld bestand (#12, versleuteling.md §4.1)', () => {
  it('onthoudt na herladen dat het plan uit een versleuteld bestand kwam', async () => {
    const data = newData()
    const a = await mount(createMemoryConnector({ data }))
    const plan = emptyPlan()
    act(() => a.store.current.replace(plan, undefined, { fromEncryptedFile: true }))
    expect(a.store.current.fromEncryptedFile).toBe(true)
    await flush()
    // Alleen het id (al zichtbare metadata, §1.2 punt 7), nooit inhoud.
    expect(await a.conn.getMeta(ENCRYPTED_ORIGIN_KEY)).toBe(plan.id)

    // "Herladen": een nieuwe instantie op dezelfde opslag.
    const b = await mount(createMemoryConnector({ data }))
    expect(b.store.current.documentId).toBe(plan.id)
    expect(b.store.current.fromEncryptedFile).toBe(true)
    // Ook na verder werken blijft de vlag staan.
    act(() => b.store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush()
    const c = await mount(createMemoryConnector({ data }))
    expect(c.store.current.fromEncryptedFile).toBe(true)
  })

  it('een gewoon geopend bestand of een nieuw plan zet de vlag uit, ook bij hetzelfde id', async () => {
    const data = newData()
    const a = await mount(createMemoryConnector({ data }))
    const plan = emptyPlan()
    act(() => a.store.current.replace(plan, undefined, { fromEncryptedFile: true }))
    await flush()
    // Hetzelfde plan, nu als klaar bestand geopend: geen versleutelde herkomst meer.
    act(() => a.store.current.replace(structuredClone(plan)))
    expect(a.store.current.fromEncryptedFile).toBe(false)
    await flush()
    expect(await a.conn.getMeta(ENCRYPTED_ORIGIN_KEY)).toBeUndefined()
    const b = await mount(createMemoryConnector({ data }))
    expect(b.store.current.fromEncryptedFile).toBe(false)

    act(() => b.store.current.replace(plan, undefined, { fromEncryptedFile: true }))
    await flush()
    act(() => b.store.current.replace(emptyPlan()))
    expect(b.store.current.fromEncryptedFile).toBe(false)
    await flush()
    expect(await b.conn.getMeta(ENCRYPTED_ORIGIN_KEY)).toBeUndefined()
  })

  it('ongedaan maken naar het versleutelde plan geeft de vlag terug', async () => {
    const { store } = await mount()
    act(() => store.current.replace(emptyPlan(), undefined, { fromEncryptedFile: true }))
    act(() => store.current.replace(emptyPlan()))
    expect(store.current.fromEncryptedFile).toBe(false)
    act(() => store.current.undo())
    expect(store.current.fromEncryptedFile).toBe(true)
  })

  it('kan de vlag niet gelezen worden, dan geldt het geladen plan als versleuteld (fail-closed)', async () => {
    const data = newData()
    const a = await mount(createMemoryConnector({ data }))
    act(() => a.store.current.update((d) => { d.familyMember.name = 'x' }))
    await flush()
    const conn = createMemoryConnector({ data })
    const real = conn.getMeta.bind(conn)
    vi.spyOn(conn, 'getMeta').mockImplementation(async (k) => {
      if (k === ENCRYPTED_ORIGIN_KEY) throw new DOMException('x', 'UnknownError')
      return real(k)
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const b = await mount(conn)
    expect(b.store.current.fromEncryptedFile).toBe(true)
  })

  it('wissen zet de vlag uit', async () => {
    const { store, conn } = await mount()
    act(() => store.current.replace(emptyPlan(), undefined, { fromEncryptedFile: true }))
    await flush()
    await act(() => store.current.wipe())
    expect(store.current.fromEncryptedFile).toBe(false)
    expect(await conn.getMeta(ENCRYPTED_ORIGIN_KEY)).toBeUndefined()
  })
})

describe('privacy: geen inhoud meer in localStorage (acceptatiecriterium #11)', () => {
  it('de store schrijft na de start nooit naar localStorage, ook niet bij migratie, autosave of wissen', async () => {
    localStorage.setItem('gezinsplan_autosave', fixture('import/autosave.json').text)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { store } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush()
    act(() => store.current.replace(emptyPlan()))
    await flush()
    await act(() => store.current.wipe())
    expect(setItem).not.toHaveBeenCalled()
    for (let i = 0; i < localStorage.length; i++) expect(LOCAL_STORAGE_KEYS).toContain(localStorage.key(i))
  })
})
