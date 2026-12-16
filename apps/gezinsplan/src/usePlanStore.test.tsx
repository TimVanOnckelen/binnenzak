import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createIndexedDbConnector, createMemoryConnector, type LocalStore, type MemoryData } from '@binnenzak/connectors'
import { ENCRYPTED_ORIGIN_KEY, IDB_DATABASES, LOCAL_STORAGE_KEYS, usePlanStore } from './usePlanStore'
import { commentsOf, historyOf, newDocumentMeta, openText, serializePlan, withCollaboration } from './format/gezinsplan'
import { CURRENT_KEY, MIGRATED_KEY } from './format/storageMigration'
import { emptyPlan } from './model'
import { BACKUP_SINCE_KEY, useBackupReminder } from './backupReminder'
import { fixture } from '../../../packages/core/src/testkit'
import { editAuthors } from '@binnenzak/export'
import { t } from './i18n'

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

function Probe({ onStore, conn, licenseReadOnly }: { onStore: (s: Store) => void; conn: LocalStore; licenseReadOnly?: boolean }) {
  const store = usePlanStore(conn, localStorage, { licenseReadOnly })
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
    expect(JSON.parse((await storedText(conn))!)).toMatchObject({ app: 'gezinsplan', schemaVersion: 4 })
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

  it('wissen laat geen back-uptijdstip achter, ook niet met de back-upherinnering erbij (#17)', async () => {
    const ref: { current?: { store: Store; backup: ReturnType<typeof useBackupReminder> } } = {}
    function WithReminder({ conn }: { conn: LocalStore }) {
      const store = usePlanStore(conn, localStorage)
      const backup = useBackupReminder({
        enabled: store.status === 'ready',
        storage: localStorage,
        storageKind: 'local',
        plan: store.documentPlan,
      })
      useEffect(() => {
        ref.current = { store, backup }
      })
      return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(<WithReminder conn={createMemoryConnector()} />))
    await act(async () => {})
    act(() => ref.current!.store.update((d) => { d.familyMember.name = SECRET }))
    expect(localStorage.getItem(BACKUP_SINCE_KEY)).not.toBeNull()
    // Zelfde volgorde als App.wipe.
    act(() => ref.current!.backup.reset())
    await act(() => ref.current!.store.wipe())
    await act(async () => {})
    expect(localStorage.getItem(BACKUP_SINCE_KEY)).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it('wissen verwijdert ook de oude sleutels uit localStorage', async () => {
    const { store } = await mount()
    localStorage.setItem('gezinsplan_autosave', '{}')
    localStorage.setItem('gezinsplan_document', '{}')
    await act(() => store.current.wipe())
    expect(localStorage.length).toBe(0)
    expect(LOCAL_STORAGE_KEYS).toEqual(['gezinsplan_page_size', 'gezinsplan_page_orientation', 'gezinsplan_backup_since', 'binnenzak_license_token'])
    expect(IDB_DATABASES).toEqual(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels', 'binnenzak-recent'])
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
    // De gedeelde instellingen van de launcher gaan mee weg (#106).
    localStorage.setItem('binnenzak_thema', 'donker')
    localStorage.setItem('binnenzak_opslag', 'toestel')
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

  it('IndexedDB niet beschikbaar: het plan uit localStorage blijft tot de gebruiker wist, en wissen laat niets in localStorage achter (#76)', async () => {
    const SEC = 'Fictief kind'
    localStorage.setItem('gezinsplan_autosave', fixture('import/autosave.json').text)
    localStorage.setItem('gezinsplan_document', `{"kapot": "${SEC}"`)
    localStorage.setItem('gezinsplan_page_size', 'A3')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const conn = createMemoryConnector()
    const stuk = new DOMException('stuk', 'InvalidStateError')
    for (const m of ['getMeta', 'clear'] as const) vi.spyOn(conn, m).mockRejectedValue(stuk)
    const { store } = await mount(conn)
    expect(store.current.storageUnavailable).toBe('InvalidStateError')
    expect(store.current.storageDeviceContent).toBe(true)
    expect(localStorage.getItem('gezinsplan_autosave')).not.toBeNull()
    // Een tijdelijke fout: in IndexedDB kan nog een plan staan, dus wissen meldt een mislukking.
    await act(() => expect(store.current.wipe()).rejects.toMatchObject({ name: 'InvalidStateError' }))
    // Het wissen mislukte: de melding blijft naar 'Gegevens wissen' verwijzen.
    expect(store.current.storageDeviceContent).toBe(true)
    expect(localStorage.length).toBe(0)
    expect(store.current.plan.familyMember.name).toBe('')
  })

  it('IndexedDB tijdelijk onbruikbaar terwijl er nog een plan en back-up in staan: wissen meldt een mislukking, geen vals "gewist" (#76)', async () => {
    const data = newData()
    const conn = createMemoryConnector({ data })
    await conn.save(fixture('import/autosave.json').text, { name: 'gezinsplan' })
    data.backups.push({ id: 1, text: '{"kapot": "Fictief kind"', reason: 'test', at: new Date(0).toISOString() })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const stuk = new DOMException('stuk', 'UnknownError')
    for (const m of ['getMeta', 'clear'] as const) vi.spyOn(conn, m).mockRejectedValue(stuk)
    const { store } = await mount(conn)
    expect(store.current.storageUnavailable).toBe('UnknownError')
    // localStorage is leeg, maar IndexedDB niet: de melding moet de wis-optie blijven noemen.
    expect(localStorage.length).toBe(0)
    expect(store.current.storageDeviceContent).toBe(true)
    await act(() => expect(store.current.wipe()).rejects.toMatchObject({ name: 'UnknownError' }))
    // Wat in IndexedDB staat, is niet gewist: de gebruiker mag dus niet "alles gewist" te zien krijgen.
    expect(data.documents.size + data.backups.length).toBeGreaterThan(0)
  })

  it('vangnet: faalt de start onverwacht, dan blijft de wis-melding staan, ook met een plan in localStorage (#76)', async () => {
    localStorage.setItem('gezinsplan_autosave', fixture('import/autosave.json').text)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const stuk = new DOMException('stuk', 'SecurityError')
    // getItem buiten de try van de migratie: startFromStores verwerpt, het vangnet in de hook neemt over.
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw stuk
    })
    const { store } = await mount()
    vi.mocked(Storage.prototype.getItem).mockRestore()
    expect(store.current.storageUnavailable).toBe('SecurityError')
    expect(store.current.storageDeviceContent).toBe(true)
  })

  it('Geen IndexedDB in deze browser: wissen lukt, want daar kan niets staan (#76)', async () => {
    localStorage.setItem('gezinsplan_autosave', fixture('import/autosave.json').text)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = await mount(createIndexedDbConnector({ app: 'gezinsplan', indexedDB: null }))
    expect(store.current.storageUnavailable).toBe('NotSupportedError')
    expect(store.current.storageDeviceContent).toBe(true)
    await act(() => store.current.wipe())
    expect(localStorage.length).toBe(0)
    // Na het wissen staat er niets meer: de melding verwijst niet meer naar 'Gegevens wissen'.
    expect(store.current.storageDeviceContent).toBe(false)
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

  it('een opmerking plaatsen (#24) laat de vlag staan, ook na herladen', async () => {
    const data = newData()
    const a = await mount(createMemoryConnector({ data }))
    const plan = emptyPlan()
    act(() => a.store.current.replace(plan, undefined, { fromEncryptedFile: true }))
    await flush()
    act(() => a.store.current.addComment(plan.familyMember.id, 'Fictieve opmerking'))
    expect(a.store.current.comments).toHaveLength(1)
    expect(a.store.current.fromEncryptedFile).toBe(true)
    await flush()
    expect(await a.conn.getMeta(ENCRYPTED_ORIGIN_KEY)).toBe(plan.id)
    const b = await mount(createMemoryConnector({ data }))
    expect(b.store.current.fromEncryptedFile).toBe(true)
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

describe('usePlanStore: herkomst van een alleen-lezen plan (#12 §4.1, review van PR #77)', () => {
  // Een alleen-lezen plan (nieuwer schema) dat ooit uit een versleuteld bestand kwam, mag PNG,
  // SVG en afdrukken niet zonder bevestiging als klare tekst laten wegschrijven. De store geeft
  // die herkomst zelf, ook na herladen en via "Verder met je laatste plan".
  const TEXT_99 = fixture('toekomst/schema-99.binnenzak').text
  const ID_99 = openText(TEXT_99).plan.id

  async function newerStored({ current, origin }: { current: boolean; origin?: string }) {
    const conn = createMemoryConnector()
    await conn.saveAtomic(TEXT_99, { id: ID_99, name: 'gezinsplan' }, {
      meta: {
        [MIGRATED_KEY]: true,
        ...(current ? { [CURRENT_KEY]: ID_99 } : {}),
        ...(origin ? { [ENCRYPTED_ORIGIN_KEY]: origin } : {}),
      },
    })
    if (!current) {
      // Een ander, gewoon plan is het lopende; het nieuwere staat ernaast (bv. uit een vorige sessie).
      const own = emptyPlan()
      await conn.saveAtomic(serializePlan(own, newDocumentMeta()), { id: own.id, name: 'gezinsplan' }, { meta: { [CURRENT_KEY]: own.id } })
    }
    return conn
  }
  const failingOrigin = (conn: LocalStore) => {
    const real = conn.getMeta.bind(conn)
    vi.spyOn(conn, 'getMeta').mockImplementation(async (k) => {
      if (k === ENCRYPTED_ORIGIN_KEY) throw new DOMException(SECRET, 'UnknownError')
      return real(k)
    })
    return vi.spyOn(console, 'error').mockImplementation(() => {})
  }

  it('bij de start (toestand blocked): de versleutelde herkomst komt mee', async () => {
    const { store } = await mount(await newerStored({ current: true, origin: ID_99 }))
    expect(store.current.readOnly).toBe(true)
    expect(store.current.autosaveBlocked).toBe('nieuwere-payload')
    expect(store.current.readOnlyFromEncryptedFile).toBe(true)
    // Het eigen plan (een leeg plan) kwam niet uit een versleuteld bestand.
    expect(store.current.fromEncryptedFile).toBe(false)
  })

  it('bij de start zonder vlag: geen versleutelde herkomst (tegenproef)', async () => {
    const { store } = await mount(await newerStored({ current: true }))
    expect(store.current.readOnly).toBe(true)
    expect(store.current.readOnlyFromEncryptedFile).toBe(false)
  })

  it('bij de start: kan de vlag niet gelezen worden, dan telt het alleen-lezen plan als versleuteld (fail-closed)', async () => {
    const conn = await newerStored({ current: true })
    const log = failingOrigin(conn)
    const { store } = await mount(conn)
    expect(store.current.readOnly).toBe(true)
    expect(store.current.readOnlyFromEncryptedFile).toBe(true)
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })

  it('"Verder" (openStored) met een alleen-lezen plan: de herkomst wordt gelezen', async () => {
    const { store } = await mount(await newerStored({ current: false, origin: ID_99 }))
    expect(store.current.readOnly).toBe(false)
    await act(async () => expect(await store.current.openStored(ID_99)).toBe('ok'))
    expect(store.current.readOnly).toBe(true)
    expect(store.current.readOnlyFromEncryptedFile).toBe(true)
  })

  it('"Verder" zonder vlag: geen versleutelde herkomst; bij een leesfout wel (fail-closed)', async () => {
    const plain = await mount(await newerStored({ current: false }))
    await act(async () => expect(await plain.store.current.openStored(ID_99)).toBe('ok'))
    expect(plain.store.current.readOnly).toBe(true)
    expect(plain.store.current.readOnlyFromEncryptedFile).toBe(false)

    const conn = await newerStored({ current: false })
    const failing = await mount(conn)
    const log = failingOrigin(conn)
    await act(async () => expect(await failing.store.current.openStored(ID_99)).toBe('ok'))
    expect(failing.store.current.readOnlyFromEncryptedFile).toBe(true)
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })

  it('openReadOnly neemt de herkomst over; terug naar het eigen plan, wissen of een klaar alleen-lezen plan zetten ze uit', async () => {
    const { store } = await mount()
    const opened = openText(TEXT_99)
    act(() => store.current.openReadOnly(opened.plan, { fromEncryptedFile: true }))
    expect(store.current.readOnlyFromEncryptedFile).toBe(true)
    act(() => store.current.closeReadOnly())
    expect(store.current.readOnlyFromEncryptedFile).toBe(false)

    act(() => store.current.openReadOnly(opened.plan, { fromEncryptedFile: true }))
    // Een volgend alleen-lezen plan uit een klaar bestand erft de herkomst niet.
    act(() => store.current.openReadOnly(opened.plan))
    expect(store.current.readOnlyFromEncryptedFile).toBe(false)

    act(() => store.current.openReadOnly(opened.plan, { fromEncryptedFile: true }))
    await act(() => store.current.wipe())
    expect(store.current.readOnly).toBe(false)
    expect(store.current.readOnlyFromEncryptedFile).toBe(false)
  })

  it('een gewoon plan openen via "Verder" sluit het alleen-lezen plan, en daarmee zijn herkomst', async () => {
    const data = newData()
    const a = await mount(createMemoryConnector({ data }))
    act(() => a.store.current.update((d) => { d.familyMember.name = 'x' }))
    await flush()
    const id = a.store.current.documentId
    act(() => a.store.current.openReadOnly(openText(TEXT_99).plan, { fromEncryptedFile: true }))
    await act(async () => expect(await a.store.current.openStored(id)).toBe('ok'))
    expect(a.store.current.readOnly).toBe(false)
    expect(a.store.current.readOnlyFromEncryptedFile).toBe(false)
  })
})

describe('usePlanStore: flushSave (#104)', () => {
  it('schrijft een openstaande autosave meteen weg, zonder de 800 ms af te wachten', async () => {
    const { store, conn } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    expect(await storedText(conn)).toBeUndefined()
    await act(async () => { await store.current.flushSave() })
    expect(await storedText(conn)).toContain(SECRET)
  })

  it('bewaart het voorbeeld nooit en doet niets zonder wijziging', async () => {
    const { store, conn } = await mount()
    await act(async () => { await store.current.flushSave() })
    expect(await storedText(conn)).toBeUndefined()
    act(() => store.current.openExample(emptyPlan()))
    await act(async () => { await store.current.flushSave() })
    expect(await storedText(conn)).toBeUndefined()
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

describe('usePlanStore: opmerkingen en geschiedenis (#24)', () => {
  it('plaatst een opmerking met auteur, tijdstip en geschiedenisregel zonder inhoud', async () => {
    const { store } = await mount()
    act(() => store.current.setAuthor('An'))
    const node = store.current.documentPlan.familyMember.id
    act(() => store.current.addComment(node, '  Let op de overgang  '))
    const [c] = store.current.comments
    expect(c).toMatchObject({ nodeId: node, by: 'An', text: 'Let op de overgang', resolved: false })
    expect(store.current.fileHistory.at(-1)).toMatchObject({ by: 'An', summary: 'Opmerking geplaatst' })
    expect(JSON.stringify(store.current.fileHistory)).not.toContain('overgang')
    act(() => store.current.resolveComment(c.id, true))
    expect(store.current.comments[0].resolved).toBe(true)
    expect(store.current.fileHistory.at(-1)?.summary).toBe('Opmerking opgelost')
  })

  it('negeert een lege opmerking en noteert bewerkingen als één regel per ronde', async () => {
    const { store } = await mount()
    act(() => store.current.addComment(store.current.documentPlan.familyMember.id, '   '))
    expect(store.current.comments).toEqual([])
    act(() => store.current.update((d) => { d.familyMember.name = 'A' }))
    act(() => store.current.update((d) => { d.familyMember.name = 'AB' }))
    expect(store.current.fileHistory.filter((e) => e.summary === 'Plan bewerkt')).toHaveLength(1)
    expect(JSON.stringify(store.current.fileHistory)).not.toContain('AB')
  })

  it('voegt opmerkingen en geschiedenis samen als een andere versie van hetzelfde document opent (review #24 punt 1)', async () => {
    const { store } = await mount()
    const plan = store.current.documentPlan
    act(() => store.current.setAuthor('An'))
    act(() => store.current.addComment(plan.familyMember.id, 'van An'))
    // De kopie van Bo: hetzelfde document (zelfde id), met een eigen opmerking.
    const theirs = openText(
      serializePlan(plan, withCollaboration(store.current.documentMeta, [{ by: 'Bo', at: '2026-01-01T09:00:00.000Z', summary: 'Plan bewerkt' }], [
        { id: '00000000-0000-4000-8000-000000000b0b', nodeId: plan.familyMember.id, by: 'Bo', at: '2026-01-01T09:00:00.000Z', text: 'van Bo', resolved: false },
      ])),
    )
    act(() => store.current.replace(theirs.plan, theirs.meta))
    expect(store.current.comments.map((c) => c.text).sort()).toEqual(['van An', 'van Bo'])
    expect(store.current.fileHistory.map((e) => e.by)).toEqual(['Bo', 'An'])
    // Ongedaan maken brengt de vorige toestand terug, zoals bij elke replace.
    act(() => store.current.undo())
    expect(store.current.comments.map((c) => c.text)).toEqual(['van An'])
  })

  it('voegt niets samen bij een ander document of een nieuw plan', async () => {
    const { store } = await mount()
    act(() => store.current.addComment(store.current.documentPlan.familyMember.id, 'eigen'))
    const other = openText(serializePlan(emptyPlan(), withCollaboration(store.current.documentMeta, [], [])))
    expect(other.plan.id).not.toBe(store.current.documentPlan.id)
    act(() => store.current.replace(other.plan, other.meta))
    expect(store.current.comments).toEqual([])
    expect(commentsOf(store.current.documentMeta)).toEqual([])
    expect(historyOf(store.current.documentMeta)).toEqual([])
  })

  it('bewaart opmerkingen in het bestand maar laat ze weg in een kopie zonder opmerkingen', async () => {
    const { store } = await mount()
    act(() => store.current.addComment(store.current.documentPlan.familyMember.id, SECRET))
    expect(store.current.fileText()).toContain(SECRET)
    expect(store.current.fileText({ withoutComments: true })).not.toContain(SECRET)
  })
})

describe('usePlanStore: licentie in alleen-lezen (#19, spec licentietoken §5.2)', () => {
  /** Mount met een schakelbare licentievlag. */
  async function mountLicense(initial: boolean) {
    const ref: { current?: Store } = {}
    const conn = createMemoryConnector()
    root = createRoot(document.createElement('div'))
    const render = (licenseReadOnly: boolean) =>
      act(async () => root!.render(<Probe conn={conn} licenseReadOnly={licenseReadOnly} onStore={(s) => { ref.current = s }} />))
    await render(initial)
    await act(async () => {})
    return { store: ref as { current: Store }, conn, render }
  }

  it('A2: update, ongedaan maken, opnieuw en opmerkingen worden geweigerd', async () => {
    const { store, render } = await mountLicense(false)
    act(() => store.current.update((d) => { d.familyMember.name = 'Eerst' }))
    act(() => store.current.undo())
    expect(store.current.canRedo).toBe(true)
    act(() => store.current.redo())
    expect(store.current.plan.familyMember.name).toBe('Eerst')
    act(() => store.current.undo())

    await render(true)
    expect(store.current.licenseReadOnly).toBe(true)
    expect(store.current.canUndo).toBe(false)
    expect(store.current.canRedo).toBe(false)
    act(() => store.current.redo())
    expect(store.current.plan.familyMember.name).toBe('')
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    expect(store.current.plan.familyMember.name).toBe('')
    act(() => store.current.addComment(store.current.plan.familyMember.id, 'een opmerking'))
    expect(store.current.comments).toHaveLength(0)
    // Een nieuw (leeg) plan maken is bewerken.
    const before = store.current.documentId
    act(() => store.current.replace(emptyPlan()))
    expect(store.current.documentId).toBe(before)
  })

  it('A1: een bestand openen werkt, en het geopende plan kan als bestand bewaard worden', async () => {
    const { store, conn } = await mountLicense(true)
    const opened = openText(fixture('geldig/plan-v2.binnenzak').text)
    act(() => store.current.replace(opened.plan, opened.meta))
    expect(store.current.documentId).toBe(opened.plan.id)
    // Bewaren als bestand (export) blijft mogelijk.
    expect(openText(store.current.fileText()).plan.id).toBe(opened.plan.id)
    // Lokaal blijft het geopende plan bewaard (openen is geen bewerken).
    await flush()
    expect(openText((await storedText(conn))!).plan.id).toBe(opened.plan.id)
  })

  it('A1: de licentievlag is los van de alleen-lezenweergave voor een nieuwer bestand', async () => {
    const { store } = await mountLicense(true)
    expect(store.current.readOnly).toBe(false)
    expect(store.current.licenseReadOnly).toBe(true)
  })

  it('terug naar bewerken als de licentie beter wordt (vernieuwing tijdens de sessie)', async () => {
    const { store, render } = await mountLicense(true)
    await render(false)
    act(() => store.current.update((d) => { d.familyMember.name = 'Nu wel' }))
    expect(store.current.plan.familyMember.name).toBe('Nu wel')
  })
})

describe('usePlanStore: voorbeeld en startscherm (#104)', () => {
  it('opent het voorbeeld zonder iets te bewaren, ook niet na een wijziging', async () => {
    const { store, conn } = await mount()
    expect(store.current.startedEmpty).toBe(true)
    act(() => store.current.openExample(emptyPlan()))
    expect(store.current.isExample).toBe(true)
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush(2000)
    expect(await storedText(conn)).toBeUndefined()
    expect(store.current.storedId).toBeNull()
    expect(store.current.savedAt).toBeNull()
  })

  it('bewaart wel zodra een ander plan geopend wordt, en dat is dan geen voorbeeld meer', async () => {
    const { store, conn } = await mount()
    act(() => store.current.openExample(emptyPlan()))
    act(() => store.current.replace(emptyPlan()))
    expect(store.current.isExample).toBe(false)
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    await flush()
    expect(await storedText(conn)).toContain(SECRET)
    expect(store.current.storedId).toBe(store.current.documentId)
  })

  it('ongedaan maken na Nieuw plan brengt het voorbeeld terug als voorbeeld, en bewaart het niet', async () => {
    const { store, conn } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = 'Eigen plan' }))
    await flush()
    const ownId = store.current.documentId
    act(() => store.current.openExample(emptyPlan()))
    act(() => store.current.update((d) => { d.familyMember.name = 'Voorbeeld aangepast' }))
    act(() => store.current.replace(emptyPlan()))
    expect(store.current.isExample).toBe(false)
    act(() => store.current.undo())
    expect(store.current.plan.familyMember.name).toBe('Voorbeeld aangepast')
    expect(store.current.isExample).toBe(true)
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    expect(store.current.isExample).toBe(true)
    await flush(2000)
    const text = await storedText(conn)
    expect(text).toContain('Eigen plan')
    expect(text).not.toContain(SECRET)
    expect(store.current.storedId).toBe(ownId)
  })

  it('ongedaan maken na een geopend bestand en opnieuw doen houden de markering per document', async () => {
    const { store, conn } = await mount()
    act(() => store.current.openExample(emptyPlan()))
    const opened = openText(serializePlan(emptyPlan(), newDocumentMeta()))
    act(() => store.current.replace(opened.plan, opened.meta))
    act(() => store.current.undo())
    expect(store.current.isExample).toBe(true)
    act(() => store.current.redo())
    expect(store.current.isExample).toBe(false)
    act(() => store.current.undo())
    await flush(2000)
    expect(await storedText(conn)).toBeUndefined()
  })

  it('het bestand van het voorbeeld heeft geen markering en opent als gewoon plan', async () => {
    const { store } = await mount()
    const example = emptyPlan()
    act(() => store.current.openExample(example))
    const text = store.current.fileText()
    expect(text.toLowerCase()).not.toContain('voorbeeld')
    const opened = openText(text)
    act(() => store.current.replace(opened.plan, opened.meta))
    expect(store.current.isExample).toBe(false)
  })

  it('peekStored leest alleen de titel, en meldt een ontbrekend document', async () => {
    const { store } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = ' Mika ' }))
    await flush()
    expect(await store.current.peekStored(store.current.documentId)).toEqual({ title: 'Mika' })
    expect(await store.current.peekStored('00000000-0000-4000-8000-000000000999')).toBe('niet-gevonden')
  })

  it('openStored opent het bewaarde document, en meldt een ontbrekend document', async () => {
    const { store } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = 'Mika' }))
    await flush()
    const id = store.current.documentId
    act(() => store.current.openExample(emptyPlan()))
    await act(async () => { expect(await store.current.openStored(id)).toBe('ok') })
    expect(store.current.isExample).toBe(false)
    expect(store.current.plan.familyMember.name).toBe('Mika')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await act(async () => { expect(await store.current.openStored('00000000-0000-4000-8000-000000000999')).toBe('niet-gevonden') })
  })

  it('openStored brengt de versleutelde herkomst (#12 §4.1) mee terug', async () => {
    const { store } = await mount()
    const plan = emptyPlan()
    act(() => store.current.replace(plan, undefined, { fromEncryptedFile: true }))
    await flush()
    act(() => store.current.openExample(emptyPlan()))
    expect(store.current.fromEncryptedFile).toBe(false)
    await act(async () => { expect(await store.current.openStored(plan.id)).toBe('ok') })
    expect(store.current.isExample).toBe(false)
    expect(store.current.fromEncryptedFile).toBe(true)
  })

  it('openStored geldt als versleuteld als de herkomst niet te lezen is (fail-closed)', async () => {
    const { store, conn } = await mount()
    act(() => store.current.update((d) => { d.familyMember.name = 'Mika' }))
    await flush()
    const id = store.current.documentId
    act(() => store.current.openExample(emptyPlan()))
    vi.spyOn(conn, 'getMeta').mockRejectedValue(new DOMException('x', 'UnknownError'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await act(async () => { expect(await store.current.openStored(id)).toBe('ok') })
    expect(store.current.fromEncryptedFile).toBe(true)
  })

  it('een voorbeeld na een plan uit een versleuteld bestand wordt nooit bewaard, en overschrijft de herkomst niet', async () => {
    const { store, conn } = await mount()
    const plan = emptyPlan()
    act(() => store.current.replace(plan, undefined, { fromEncryptedFile: true }))
    await flush()
    act(() => store.current.openExample(emptyPlan()))
    act(() => store.current.update((d) => { d.familyMember.name = SECRET }))
    act(() => store.current.addComment(store.current.plan.familyMember.id, 'Fictief'))
    expect(store.current.isExample).toBe(true)
    await flush(2000)
    await act(async () => { await store.current.flushSave() })
    expect(await storedText(conn)).not.toContain(SECRET)
    expect(await conn.getMeta(ENCRYPTED_ORIGIN_KEY)).toBe(plan.id)
  })

  it('startedEmpty is false met een bewaard plan', async () => {
    const conn = createMemoryConnector()
    const first = await mount(conn)
    act(() => first.store.current.update((d) => { d.familyMember.name = 'Mika' }))
    await flush()
    const second = await mount(conn)
    expect(second.store.current.startedEmpty).toBe(false)
    expect(second.store.current.storedId).toBe(first.store.current.documentId)
  })
})

describe('usePlanStore: limiet van back-ups (B-32, #76)', () => {
  const backup = (id: number) => ({ id, text: `{kapot ${id}`, reason: 'geen-json', at: new Date(0).toISOString() })

  /** Een bewaard plan dat niet te lezen is: de start verplaatst het naar de back-ups. */
  async function withBrokenCurrent(existing: number) {
    const data = newData()
    const conn = createMemoryConnector({ data })
    const ref = await conn.save('{kapot', { name: 'gezinsplan' })
    await conn.setMeta({ [CURRENT_KEY]: ref.id, [MIGRATED_KEY]: true })
    for (let i = 1; i <= existing; i++) data.backups.push(backup(i))
    return { data, conn }
  }

  it('een vierde back-up verdringt de oudste, en de app meldt dat (zonder inhoud)', async () => {
    const { data, conn } = await withBrokenCurrent(3)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = await mount(conn)
    expect(data.backups).toHaveLength(3)
    expect(store.current.backupTrimmed).toBe(true)
    expect(store.current.recovered).toHaveLength(3)
    // De kopie die de gebruiker nu ziet, is de nieuwste en dus niet weggevallen.
    expect(store.current.recovered.map((r) => r.text)).toContain('{kapot')
  })

  it('onder de limiet geen melding', async () => {
    const { conn } = await withBrokenCurrent(2)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = await mount(conn)
    expect(store.current.recovered).toHaveLength(3)
    expect(store.current.backupTrimmed).toBe(false)
  })

  it('wissen haalt de melding weg', async () => {
    const { conn } = await withBrokenCurrent(3)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = await mount(conn)
    expect(store.current.backupTrimmed).toBe(true)
    await act(() => store.current.wipe())
    expect(store.current.backupTrimmed).toBe(false)
  })
})

describe('usePlanStore: posities van bubbles (#130, spec mindmap-bewerken.md §6.3, §15.1)', () => {
  const PLAN_V3 = fixture('geldig/plan-v3.binnenzak').text
  // Id's uit de fixture: onderdeel met positie, subonderdeel met positie, onderdeel zonder positie.
  const A = '00000000-0000-4000-8000-000000000103'
  const SUB = '00000000-0000-4000-8000-000000000101'
  const FREE = '00000000-0000-4000-8000-000000000107'

  const pos = (store: { current: Store }, id: string) => {
    const all = store.current.plan.aspects.flatMap((a) => [a, ...(a.subAspects ?? [])])
    const a = all.find((x) => x.id === id)!
    return a.x === undefined && a.y === undefined ? null : [a.x, a.y]
  }

  /** Mount en open plan-v3 als bestand: daarna staat er precies één stap (het openen) in de undo. */
  async function mountWithPlan(conn?: LocalStore, licenseReadOnly?: boolean) {
    const m = conn ? await mount(conn) : await mount()
    const opened = openText(PLAN_V3)
    act(() => m.store.current.replace(opened.plan, opened.meta))
    if (licenseReadOnly) {
      await act(async () => root!.render(<Probe conn={m.conn} licenseReadOnly onStore={(s) => { m.store.current = s }} />))
    }
    return m
  }

  it('punt 10: setPosition zet een genormaliseerde positie; één undo draait ze terug en één redo zet ze terug', async () => {
    const { store } = await mountWithPlan()
    act(() => store.current.setPosition(FREE, 10.6, 99999))
    expect(pos(store, FREE)).toEqual([11, 5000])
    act(() => store.current.undo())
    expect(pos(store, FREE)).toBeNull()
    act(() => store.current.redo())
    expect(pos(store, FREE)).toEqual([11, 5000])
  })

  it('punt 10: clearPosition wist één positie; één undo brengt ze terug', async () => {
    const { store } = await mountWithPlan()
    act(() => store.current.clearPosition(SUB))
    expect(pos(store, SUB)).toBeNull()
    expect(pos(store, A)).toEqual([420, -180])
    act(() => store.current.undo())
    expect(pos(store, SUB)).toEqual([34, 96])
    act(() => store.current.redo())
    expect(pos(store, SUB)).toBeNull()
  })

  it('punt 10: clearAllPositions wist ze op elk niveau als één stap', async () => {
    const { store } = await mountWithPlan()
    act(() => store.current.clearAllPositions())
    expect([pos(store, A), pos(store, SUB), pos(store, FREE)]).toEqual([null, null, null])
    expect(JSON.stringify(store.current.plan)).not.toMatch(/"x":|"y":/)
    act(() => store.current.undo())
    expect([pos(store, A), pos(store, SUB)]).toEqual([[420, -180], [34, 96]])
  })

  it('punt 11: coalesce binnen 1,5 s is één stap, zonder coalesce drie, met een pauze twee', async () => {
    const { store } = await mountWithPlan()
    act(() => store.current.setPosition(A, 430, -180, { coalesce: true }))
    act(() => store.current.setPosition(A, 440, -180, { coalesce: true }))
    act(() => store.current.setPosition(A, 450, -180, { coalesce: true }))
    act(() => store.current.undo())
    expect(pos(store, A)).toEqual([420, -180])

    act(() => store.current.setPosition(A, 1, 1))
    act(() => store.current.setPosition(A, 2, 2))
    act(() => store.current.setPosition(A, 3, 3))
    act(() => store.current.undo())
    expect(pos(store, A)).toEqual([2, 2])
    act(() => store.current.undo())
    expect(pos(store, A)).toEqual([1, 1])
    act(() => store.current.undo())
    expect(pos(store, A)).toEqual([420, -180])

    act(() => store.current.setPosition(A, 10, 0, { coalesce: true }))
    act(() => store.current.setPosition(A, 20, 0, { coalesce: true }))
    // Alleen de klok verzetten, niet de timers: zo start de autosave niet buiten act().
    vi.setSystemTime(Date.now() + 1600)
    act(() => store.current.setPosition(A, 30, 0, { coalesce: true }))
    act(() => store.current.undo())
    expect(pos(store, A)).toEqual([20, 0])
    act(() => store.current.undo())
    expect(pos(store, A)).toEqual([420, -180])
  })

  it('punt 11: coalesce geldt per kaart: een andere kaart is een nieuwe stap', async () => {
    const { store } = await mountWithPlan()
    act(() => store.current.setPosition(A, 430, -180, { coalesce: true }))
    act(() => store.current.setPosition(SUB, 40, 96, { coalesce: true }))
    act(() => store.current.undo())
    expect(pos(store, SUB)).toEqual([34, 96])
    expect(pos(store, A)).toEqual([430, -180])
  })

  it('punt 12: een actie die niets verandert, maakt geen undo-stap en geen geschiedenisregel', async () => {
    const { store } = await mountWithPlan()
    const meta = store.current.documentMeta
    const plan = store.current.plan
    const UNKNOWN = '00000000-0000-4000-8000-0000000009ff'
    act(() => store.current.setPosition(A, 420, -180))
    // Afgerond is dit dezelfde plek.
    act(() => store.current.setPosition(A, 420.3, -179.6))
    act(() => store.current.setPosition(UNKNOWN, 1, 1))
    act(() => store.current.setPosition(FREE, NaN, 1))
    act(() => store.current.clearPosition(FREE))
    act(() => store.current.clearPosition(UNKNOWN))
    expect(store.current.plan).toBe(plan)
    expect(store.current.documentMeta).toBe(meta)
    // Eén undo brengt het lege plan van vóór het openen terug: er zat geen lege stap tussen.
    act(() => store.current.undo())
    expect(store.current.plan.aspects).toHaveLength(0)
    expect(store.current.canUndo).toBe(false)
  })

  it('punt 12: clearAllPositions zonder posities doet niets', async () => {
    const { store } = await mount()
    const before = store.current.plan
    act(() => store.current.update((d) => { d.aspects.push({ id: crypto.randomUUID(), title: 'T', color: '#FF6B6B', details: [] }) }))
    const withAspect = store.current.plan
    act(() => store.current.clearAllPositions())
    expect(store.current.plan).toBe(withAspect)
    act(() => store.current.undo())
    expect(store.current.plan).toBe(before)
  })

  it('punt 13: in een alleen-lezen plan (nieuwere versie) doen de acties niets', async () => {
    const { store } = await mountWithPlan()
    const own = store.current.documentPlan
    act(() => store.current.openReadOnly(openText(fixture('toekomst/schema-99.binnenzak').text).plan))
    act(() => store.current.setPosition(FREE, 1, 2))
    act(() => store.current.clearPosition(A))
    act(() => store.current.clearAllPositions())
    expect(store.current.documentPlan).toBe(own)
    act(() => store.current.closeReadOnly())
    expect(pos(store, A)).toEqual([420, -180])
    expect(pos(store, FREE)).toBeNull()
  })

  it('punt 13: met een licentie in alleen-lezen doen de acties niets', async () => {
    const { store } = await mountWithPlan(undefined, true)
    expect(store.current.licenseReadOnly).toBe(true)
    const own = store.current.documentPlan
    act(() => store.current.setPosition(FREE, 1, 2))
    act(() => store.current.clearPosition(A))
    act(() => store.current.clearAllPositions())
    expect(store.current.documentPlan).toBe(own)
  })

  it('punt 5: posities blijven na autosave en herladen, en in "Bewaren als bestand"', async () => {
    const conn = createMemoryConnector({ data: newData() })
    const { store } = await mountWithPlan(conn)
    act(() => store.current.setPosition(FREE, -250, 125))
    await flush()
    const saved = (await storedText(conn))!
    expect(JSON.parse(saved).schemaVersion).toBe(4)
    const second = await mount(conn)
    expect(pos(second.store, A)).toEqual([420, -180])
    expect(pos(second.store, SUB)).toEqual([34, 96])
    expect(pos(second.store, FREE)).toEqual([-250, 125])
    const file = openText(second.store.current.fileText())
    expect(file.plan.aspects.map((a) => [a.x, a.y])).toEqual([[420, -180], [-5000, 5000], [-250, 125]])
  })

  it('punt 6: een plan zonder posities krijgt er bij bewerken en bewaren geen bij', async () => {
    const conn = createMemoryConnector({ data: newData() })
    const { store } = await mount(conn)
    const opened = openText(fixture('geldig/plan-v3-zonder-posities.binnenzak').text)
    act(() => store.current.replace(opened.plan, opened.meta))
    act(() => store.current.update((d) => { d.aspects[0].title = 'Ander domein' }))
    await flush()
    const saved = JSON.parse((await storedText(conn))!) as { payload: unknown }
    expect(JSON.stringify(saved.payload)).not.toMatch(/"x":|"y":/)
    expect(store.current.fileText()).not.toMatch(/"x":|"y":/)
  })
})

describe('usePlanStore: de gekozen weergave (#158, B-56, spec weergaven.md §10, T10)', () => {
  const PLAN_V4 = fixture('geldig/plan-v4-zonder-weergave.binnenzak').text

  async function mountWithPlan(conn?: LocalStore, licenseReadOnly?: boolean) {
    const m = conn ? await mount(conn) : await mount()
    const opened = openText(PLAN_V4)
    act(() => m.store.current.replace(opened.plan, opened.meta))
    if (licenseReadOnly) {
      await act(async () => root!.render(<Probe conn={m.conn} licenseReadOnly onStore={(s) => { m.store.current = s }} />))
    }
    return m
  }

  it('setView maakt één undo-stap en een autosave, maar geen geschiedenisregel; undo zet "geen weergave" exact terug', async () => {
    const conn = createMemoryConnector({ data: newData() })
    const { store } = await mountWithPlan(conn)
    await flush()
    const save = vi.spyOn(conn, 'saveAtomic')
    const saveOne = vi.spyOn(conn, 'save')
    const metaBefore = store.current.documentMeta
    const updatedBefore = store.current.plan.updatedAt
    expect(store.current.plan).not.toHaveProperty('view')

    const historyBefore = historyOf(metaBefore)

    act(() => store.current.setView('tabel'))
    expect(store.current.plan.view).toBe('tabel')
    // Bewaard zoals een wijziging (B-56), maar geen bewerking van de inhoud: geen regel in de
    // geschiedenis, dus ook geen auteurschap in de dossier-PDF (B-57, weergaven.md §10).
    expect(store.current.documentMeta).toBe(metaBefore)
    expect(historyOf(store.current.documentMeta)).toEqual(historyBefore)
    expect(store.current.plan.updatedAt).not.toBe(updatedBefore)
    await flush()
    expect(save.mock.calls.length + saveOne.mock.calls.length).toBeGreaterThan(0)
    expect(JSON.parse((await storedText(conn))!).payload.view).toBe('tabel')

    act(() => store.current.undo())
    expect(store.current.plan).not.toHaveProperty('view')
    act(() => store.current.redo())
    expect(store.current.plan.view).toBe('tabel')
  })

  it('wie alleen van weergave wisselde, staat niet als auteur in de dossier-PDF (B-57)', async () => {
    const { store } = await mountWithPlan()
    const before = historyOf(store.current.documentMeta).length
    act(() => store.current.setAuthor('Alleen Kijker'))
    act(() => store.current.setView('tabel'))
    act(() => store.current.setView('boom'))
    act(() => store.current.setView('mindmap'))
    expect(store.current.fileHistory).toHaveLength(before)
    expect(editAuthors(store.current.fileHistory, t('geschiedenis.bewerkt'))).not.toContain('Alleen Kijker')
    // Ook niet via het bewaarde bestand (de PDF kan uit een geopend bestand komen).
    expect(store.current.fileText()).not.toContain('Alleen Kijker')

    // Ter controle: een echte bewerking maakt de gebruiker wel auteur.
    act(() => store.current.update((d) => { d.aspects[0].title = 'Ander domein' }))
    expect(editAuthors(store.current.fileHistory, t('geschiedenis.bewerkt'))).toContain('Alleen Kijker')
  })

  it('een weergavewissel tussen twee bewerkingen verlengt de regel "Plan bewerkt" niet en maakt er geen nieuwe', async () => {
    const { store } = await mountWithPlan()
    act(() => store.current.setAuthor('An'))
    act(() => store.current.update((d) => { d.aspects[0].title = 'Eerste' }))
    const afterEdit = store.current.fileHistory
    await flush(60_000)
    act(() => store.current.setView('kaarten'))
    expect(store.current.fileHistory).toEqual(afterEdit)
    // De wissel blijft wel één eigen undo-stap: undo neemt alleen de weergave terug.
    act(() => store.current.undo())
    expect(store.current.plan).not.toHaveProperty('view')
    expect(store.current.plan.aspects[0].title).toBe('Eerste')
  })

  it('setView met de huidige waarde maakt geen stap en geen autosave', async () => {
    const conn = createMemoryConnector({ data: newData() })
    const { store } = await mountWithPlan(conn)
    act(() => store.current.setView('kaarten'))
    await flush()
    const plan = store.current.plan
    const meta = store.current.documentMeta
    const save = vi.spyOn(conn, 'saveAtomic')
    const saveOne = vi.spyOn(conn, 'save')
    act(() => store.current.setView('kaarten'))
    await flush()
    expect(store.current.plan).toBe(plan)
    expect(store.current.documentMeta).toBe(meta)
    expect(save).not.toHaveBeenCalled()
    expect(saveOne).not.toHaveBeenCalled()
    // Eén undo brengt "geen weergave" terug: er zat geen lege stap tussen.
    act(() => store.current.undo())
    expect(store.current.plan).not.toHaveProperty('view')
  })

  it('terug naar Mindmap zet de waarde expliciet; undo zet de vorige keuze terug', async () => {
    const { store } = await mountWithPlan()
    act(() => store.current.setView('boom'))
    act(() => store.current.setView('mindmap'))
    expect(store.current.plan.view).toBe('mindmap')
    act(() => store.current.undo())
    expect(store.current.plan.view).toBe('boom')
  })

  it('een sleutel buiten de allowlist verandert niets', async () => {
    const { store } = await mountWithPlan()
    const plan = store.current.plan
    for (const v of ['tijdlijn', '__proto__', '', null, 42]) act(() => store.current.setView(v as never))
    expect(store.current.plan).toBe(plan)
  })

  it('in alleen-lezen (nieuwere versie) verandert er niets aan het eigen plan', async () => {
    const { store } = await mountWithPlan()
    const own = store.current.documentPlan
    act(() => store.current.openReadOnly(openText(fixture('toekomst/schema-99.binnenzak').text).plan))
    act(() => store.current.setView('tabel'))
    expect(store.current.documentPlan).toBe(own)
    expect(store.current.plan).not.toHaveProperty('view')
    act(() => store.current.closeReadOnly())
    expect(store.current.plan).not.toHaveProperty('view')
  })

  it('met een licentie in alleen-lezen verandert er niets', async () => {
    const { store } = await mountWithPlan(undefined, true)
    expect(store.current.licenseReadOnly).toBe(true)
    const own = store.current.documentPlan
    act(() => store.current.setView('tabel'))
    expect(store.current.documentPlan).toBe(own)
  })

  it('tijdens het laden verandert er niets', async () => {
    let release: () => void = () => {}
    const conn = createMemoryConnector({ data: newData() })
    const gate = new Promise<void>((r) => { release = r })
    const getMeta = conn.getMeta.bind(conn)
    vi.spyOn(conn, 'getMeta').mockImplementation(async (k) => { await gate; return getMeta(k) })
    const ref: { current?: Store } = {}
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(<Probe conn={conn} onStore={(s) => { ref.current = s }} />))
    expect(ref.current!.status).toBe('loading')
    const plan = ref.current!.plan
    act(() => ref.current!.setView('tabel'))
    expect(ref.current!.plan).toBe(plan)
    await act(async () => { release(); await vi.advanceTimersByTimeAsync(0) })
    await act(async () => {})
    expect(ref.current!.plan).not.toHaveProperty('view')
  })

  it('overleeft een herlading: autosave, de store opnieuw aanmaken, en de weergave is dezelfde', async () => {
    const conn = createMemoryConnector({ data: newData() })
    const { store } = await mountWithPlan(conn)
    const historyBefore = store.current.fileHistory
    act(() => store.current.setView('levenswiel'))
    await flush()
    const second = await mount(conn)
    expect(second.store.current.plan.view).toBe('levenswiel')
    // Bewaard zonder geschiedenisregel (weergaven.md §10, B-57).
    expect(second.store.current.fileHistory).toEqual(historyBefore)
    expect(openText(second.store.current.fileText()).plan.view).toBe('levenswiel')
  })

  it('T7: geen nieuwe sleutel per toestel: localStorage en IndexedDB-namen zijn exact die van vóór #158', async () => {
    expect(LOCAL_STORAGE_KEYS).toEqual(['gezinsplan_page_size', 'gezinsplan_page_orientation', 'gezinsplan_backup_since', 'binnenzak_license_token'])
    expect(IDB_DATABASES).toEqual(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels', 'binnenzak-recent'])
    const { store } = await mountWithPlan()
    const before = Object.keys(localStorage).sort()
    act(() => store.current.setView('tabel'))
    await flush()
    expect(Object.keys(localStorage).sort()).toEqual(before)
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/tabel|view|weergave/)
  })
})
