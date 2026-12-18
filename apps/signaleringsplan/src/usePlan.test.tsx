import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { CryptoError, FormatError, PBKDF2_ITERATIONS } from '@binnenzak/core'
import {
  ENCRYPTED_ORIGIN_KEY,
  createAppKeyring,
  createFileConnector,
  createMemoryConnector,
  type FileConnector,
  type LocalStore,
} from '@binnenzak/connectors'
import { fakeAuthenticator } from '../../../packages/core/src/crypto/passkey.testkit'
import { APP_ID } from './format/signaleringsplan'
import type { SignaleringsplanPayload } from './format/types'
import { ENCRYPTED_FILE_NAME, FILE_NAME, createPlanSession, usePlan, type PlanSession } from './usePlan'
import { chromeWindow, safariWindow } from './test/fakeFiles'

/*
 * #177, bouwplan test 1: per variant een plan maken, bewaren, sluiten en heropenen, en dezelfde
 * payload terugkrijgen. Fictieve gegevens; MARKER-teksten bewijzen dat niets leesbaar lekt.
 * PBKDF2 draait met de echte 600 000 iteraties van productie (B-25): de app geeft geen
 * testinstelling door, dus er is ook geen weg om ze in productie te verlagen.
 */

const MARKER = 'MARKER-naam-Geheim-Kind'
const ZIN = 'vier losse woorden hier'
const TEXTS = {
  fasen: [
    { naam: 'Groen', omschrijving: 'Rustig' },
    { naam: 'Oranje', omschrijving: 'Spanning' },
    { naam: 'Rood', omschrijving: 'Crisis' },
  ],
}

function session(store: LocalStore, files: FileConnector, log = vi.fn()): PlanSession {
  return createPlanSession({ store, files, newPlanTexts: TEXTS, log })
}

const withMarker = (plan: SignaleringsplanPayload): SignaleringsplanPayload => ({
  ...plan,
  kop: { ...plan.kop, voornaam: MARKER, achternaam: 'Janssens' },
  fasen: plan.fasen.map((f, i) => (i === 0 ? { ...f, signalen: [{ id: '0a5b9c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d', html: `<p>${MARKER} wordt stil</p>` }] } : f)),
  contacten: [{ id: '1b6c0d2f-3a4e-4b6c-9d7e-8f9a0b1c2d3e', rol: 'Mama', naam: MARKER, telefoon: '+32 000 00 00 00', faseIds: [plan.fasen[1].id] }],
})

/** Alles wat in een nep-IndexedDB staat, als tekst (ook ArrayBuffers), om naar klare tekst te zoeken. */
async function dumpDatabases(factory: IDBFactory): Promise<string> {
  const parts: string[] = []
  const decode = (v: unknown): unknown => {
    if (v instanceof ArrayBuffer) return new TextDecoder('latin1').decode(v)
    if (ArrayBuffer.isView(v)) return new TextDecoder('latin1').decode(v as Uint8Array)
    if (Array.isArray(v)) return v.map(decode)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]))
    return v
  }
  for (const { name } of await factory.databases()) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = factory.open(name!)
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    for (const storeName of [...db.objectStoreNames]) {
      const all = await new Promise<unknown[]>((resolve, reject) => {
        const r = db.transaction(storeName).objectStore(storeName).getAll()
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
      parts.push(JSON.stringify(decode(all)))
    }
    db.close()
  }
  return parts.join('\n')
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a. onversleuteld, als bestand, met de terugval van Safari en iPad (B-06)', () => {
  it('maken, bewaren als download, sluiten en heropenen als upload geeft dezelfde payload', async () => {
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    expect(files.capabilities().native).toBe(false)
    const s = session(createMemoryConnector(), files)

    const nieuw = s.newPlan()
    expect(nieuw.plan.fasen.map((f) => [f.naam, f.toon, f.omschrijving])).toEqual([
      ['Groen', 'groen', 'Rustig'],
      ['Oranje', 'oranje', 'Spanning'],
      ['Rood', 'rood', 'Crisis'],
    ])
    s.update(withMarker(nieuw.plan))
    const plan = s.snapshot().doc!.plan

    const saved = await s.saveToFile()
    expect(saved).toMatchObject({ kind: 'bewaard', native: false })
    expect(fake.downloads).toHaveLength(1)
    expect(fake.downloads[0].name).toBe(FILE_NAME)
    const text = await fake.downloads[0].blob.text()
    expect(text.startsWith('{')).toBe(true)
    expect(JSON.parse(text)).toMatchObject({ app: 'signaleringsplan', encryption: null })

    await s.close()
    expect(s.snapshot().doc).toBeNull()

    fake.choose(text)
    const terug = await s.openFile()
    expect(terug.kind).toBe('geopend')
    if (terug.kind !== 'geopend') return
    expect(terug.doc.plan).toEqual(plan)
    expect(terug.doc.encryptedOrigin).toBe(false)
    // Byte-gelijk: opnieuw bewaren zonder wijziging geeft dezelfde tekst.
    await s.saveToFile()
    expect(await fake.downloads[1].blob.text()).toBe(text)
  })

  it('een geannuleerde kiezer is geen plan en geen wijziging', async () => {
    const fake = safariWindow()
    const s = session(createMemoryConnector(), createFileConnector({ window: fake.window }))
    s.newPlan()
    const voor = s.snapshot().doc
    await expect(s.openFile()).rejects.toMatchObject({ name: 'AbortError' })
    expect(s.snapshot().doc).toBe(voor)
  })
})

describe('b. versleuteld met de toestelsleutel (IndexedDB, ADR-0004 laag 1)', () => {
  it('na "herladen" (een nieuwe sleutelring op dezelfde opslag) is het plan terug, en nergens in klare tekst', async () => {
    const factory = new IDBFactory()
    const files = createFileConnector({ window: safariWindow().window })
    const k1 = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
    const s1 = session(k1.store, files)
    expect(await s1.start()).toBeNull()
    expect(await s1.hasStored()).toBe(false)
    s1.update(withMarker(s1.newPlan().plan))
    s1.update(withMarker(s1.snapshot().doc!.plan))
    const plan = s1.snapshot().doc!.plan
    await s1.close()
    expect(s1.snapshot().local).toBe('bewaard')

    const raw = await dumpDatabases(factory)
    expect(raw.length).toBeGreaterThan(100)
    expect(raw).not.toContain(MARKER)
    expect(raw).not.toContain('Janssens')
    expect(raw).not.toContain('"voornaam"')
    expect(raw).not.toContain('+32 000')
    k1.store.close()

    const k2 = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
    const s2 = session(k2.store, files)
    expect(await s2.hasStored()).toBe(true)
    const doc = await s2.start()
    expect(doc?.plan).toEqual(plan)
    expect(doc?.encryptedOrigin).toBe(false)
    k2.store.close()
  })

  it('de sleutel van een andere app (Gezinsplan) opent het plan niet', async () => {
    const factory = new IDBFactory()
    const files = createFileConnector({ window: safariWindow().window })
    const k = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
    const s = session(k.store, files)
    s.newPlan()
    await s.close()
    k.store.close()
    const ander = createAppKeyring({ app: 'gezinsplan', indexedDB: factory, webauthn: null })
    expect(await session(ander.store, files).start()).toBeNull()
    ander.store.close()
  })

  it('met een passkey (ADR-0004): na herladen eerst vergrendeld, na ontgrendelen hetzelfde plan', async () => {
    const factory = new IDBFactory()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const files = createFileConnector({ window: safariWindow().window })
    const k1 = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: a.env })
    const s1 = session(k1.store, files)
    s1.update(withMarker(s1.newPlan().plan))
    const plan = s1.snapshot().doc!.plan
    await s1.flush()
    const reg = await k1.registerForUnlock()
    await k1.turnOnPasskey(await k1.confirmPasskey(reg))
    await s1.close()
    k1.store.close()
    expect(await dumpDatabases(factory)).not.toContain(MARKER)

    const k2 = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: a.env })
    expect(await k2.isLocked()).toBe(true)
    const s2 = session(k2.store, files)
    await expect(s2.start()).rejects.toMatchObject({ code: 'vergrendeld' })
    await k2.unlock()
    expect((await s2.start())?.plan).toEqual(plan)
    k2.store.close()
  })
})

describe('c. met een wachtwoordzin (laag 3, versleuteling.md §4)', () => {
  it('bewaren als versleuteld bestand en heropenen; de herkomstvlag blijft na herladen', async () => {
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    const store = createMemoryConnector()
    const s = session(store, files)
    s.update(withMarker(s.newPlan().plan))
    const plan = s.snapshot().doc!.plan

    const saved = await s.saveToFile({ passphrase: ZIN })
    expect(saved.kind).toBe('bewaard')
    expect(fake.downloads[0].name).toBe(ENCRYPTED_FILE_NAME)
    const text = await fake.downloads[0].blob.text()
    expect(text).not.toContain(MARKER)
    expect(text).not.toContain('Janssens')
    const env = JSON.parse(text)
    expect(env.encryption).toMatchObject({ kdf: 'PBKDF2-SHA256', params: { iterations: PBKDF2_ITERATIONS } })
    await s.close()

    fake.choose(text)
    expect(await s.openFile()).toEqual({ kind: 'wachtwoordzin' })
    expect(s.snapshot().awaitingPassphrase).toBe(true)
    // Een verkeerde zin: de CryptoError-code, en de dialoog kan opnieuw vragen.
    await expect(s.openWithPassphrase('een verkeerde zin hier')).rejects.toMatchObject({ code: 'verkeerde-zin' })
    expect(s.snapshot().awaitingPassphrase).toBe(true)
    const terug = await s.openWithPassphrase(ZIN)
    expect(terug.doc.plan).toEqual(plan)
    expect(terug.doc.encryptedOrigin).toBe(true)
    await s.flush()
    expect(await store.getMeta(ENCRYPTED_ORIGIN_KEY)).toBe(terug.doc.meta.envelope.id)

    // "Herladen": een nieuwe sessie op dezelfde opslag kent de herkomst nog (§11 punt 16).
    const s2 = session(store, files)
    expect((await s2.start())?.encryptedOrigin).toBe(true)
    // Geen stille klare kopie: eerst een bevestiging, en zonder bevestiging geen download.
    const n = fake.downloads.length
    expect(await s2.saveToFile()).toEqual({ kind: 'bevestiging-nodig', download: false, klareKopie: true })
    expect(fake.downloads).toHaveLength(n)
    expect(await s2.saveToFile({ plainConfirmed: true })).toMatchObject({ kind: 'bewaard' })
    expect(fake.downloads).toHaveLength(n + 1)
  })

  it('een zin van 11 tekens (na NFC) wordt geweigerd (B-26); 12 mag', async () => {
    const s = session(createMemoryConnector(), createFileConnector({ window: safariWindow().window }))
    s.newPlan()
    await expect(s.encryptForFile('elf tekens!')).rejects.toMatchObject({ code: 'zin-te-kort' })
    // "é" als e + combinerend accent telt na NFC als één teken: 11 tekens, dus geweigerd.
    await expect(s.encryptForFile('tien teken' + 'e\u0301')).rejects.toBeInstanceOf(CryptoError)
    await expect(s.encryptForFile('twaalf tekens')).resolves.toContain('"encryption"')
  })

  it('een onversleuteld bestand openen zet de herkomstvlag uit', async () => {
    const fake = safariWindow()
    const store = createMemoryConnector()
    const s = session(store, createFileConnector({ window: fake.window }))
    s.newPlan()
    await s.saveToFile({ passphrase: ZIN })
    fake.choose(await fake.downloads[0].blob.text())
    await s.openFile()
    await s.openWithPassphrase(ZIN)
    await s.saveToFile({ plainConfirmed: true })
    fake.choose(await fake.downloads[1].blob.text())
    const klaar = await s.openFile()
    expect(klaar.kind === 'geopend' && klaar.doc.encryptedOrigin).toBe(false)
    await s.flush()
    expect(await store.getMeta(ENCRYPTED_ORIGIN_KEY)).toBeUndefined()
  })
})

describe('terugschrijven met de File System Access API (Chrome, Edge)', () => {
  it('na openen schrijft "Bewaren als bestand" terug naar hetzelfde bestand, met de etag', async () => {
    const fake = chromeWindow()
    const files = createFileConnector({ window: fake.window })
    const s = session(createMemoryConnector(), files)
    const { fixture } = await import('../../../packages/core/src/testkit')
    const text = fixture('signaleringsplan/geldig/volledig.binnenzak').text
    fake.choose(text)
    const o = await s.openFile()
    expect(o.kind).toBe('geopend')
    const r = await s.saveToFile()
    expect(r).toMatchObject({ kind: 'bewaard', native: true })
    // Ongewijzigd bewaard: byte-gelijk terug in hetzelfde bestand.
    expect(fake.text()).toBe(text)
  })

  it('is het bestand intussen weg, dan een NotFoundError, en "als nieuw bestand" lukt wel', async () => {
    const fake = chromeWindow()
    const s = session(createMemoryConnector(), createFileConnector({ window: fake.window }))
    const { fixture } = await import('../../../packages/core/src/testkit')
    fake.choose(fixture('signaleringsplan/geldig/volledig.binnenzak').text)
    await s.openFile()
    fake.gone()
    await expect(s.saveToFile()).rejects.toMatchObject({ name: 'NotFoundError' })
    fake.choose('')
    await expect(s.saveToFile({ asNew: true })).resolves.toMatchObject({ kind: 'bewaard' })
  })

  it('een versleuteld bestand wordt nooit teruggeschreven als klare tekst', async () => {
    const fake = chromeWindow()
    const s = session(createMemoryConnector(), createFileConnector({ window: fake.window }))
    s.newPlan()
    await s.saveToFile({ passphrase: ZIN })
    const versleuteld = fake.text()
    fake.choose(versleuteld)
    await s.openFile()
    await s.openWithPassphrase(ZIN)
    expect(await s.saveToFile()).toEqual({ kind: 'bevestiging-nodig', download: false, klareKopie: true })
    expect(fake.text()).toBe(versleuteld)
  })
})

describe('alleen-lezen en de hook', () => {
  it('een plan met een nieuwere schemaVersion wordt getoond, maar nooit lokaal of als bestand bewaard', async () => {
    const fake = safariWindow()
    const store = createMemoryConnector()
    const s = session(store, createFileConnector({ window: fake.window }))
    const { fixture } = await import('../../../packages/core/src/testkit')
    fake.choose(fixture('signaleringsplan/toekomst/schema-2.binnenzak').text)
    const o = await s.openFile()
    expect(o.kind === 'geopend' && o.doc.readOnly).toBe(true)
    await s.flush()
    expect(await s.hasStored()).toBe(false)
    await expect(s.saveToFile()).rejects.toBeInstanceOf(FormatError)
    expect(fake.downloads).toHaveLength(0)
  })

  it('usePlan volgt de sessie', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const s = session(createMemoryConnector(), createFileConnector({ window: safariWindow().window }))
    const seen: (number | null)[] = []
    function Probe() {
      const snap = usePlan(s)
      seen.push(snap.doc ? snap.doc.plan.fasen.length : null)
      return null
    }
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => root.render(<Probe />))
    await act(async () => void s.newPlan())
    await act(async () => s.close())
    act(() => root.unmount())
    expect(seen[0]).toBeNull()
    expect(seen).toContain(3)
    expect(seen.at(-1)).toBeNull()
  })
})

/*
 * #188, spec §5.4 en §11.4 test 13: in de modus `shared` vraagt elke download eerst de waarschuwing
 * over de map Downloads. Het vangnet zit in de sessie, onder de UI: zonder `downloadConfirmed` gaat er
 * niets naar de connector en draait er geen versleuteling.
 */
describe('downloads bevestigen (confirmDownloads, #188)', () => {
  const sessieMet = (files: FileConnector, confirmDownloads = true) =>
    createPlanSession({ store: createMemoryConnector(), files, newPlanTexts: TEXTS, confirmDownloads })

  it('zonder File System Access API: eerst bevestiging-nodig met download, geen files.save en geen versleuteling', async () => {
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    const s = sessieMet(files)
    s.newPlan()
    const save = vi.spyOn(files, 'save')
    const encrypt = vi.spyOn(s, 'encryptForFile')
    expect(await s.saveToFile()).toEqual({ kind: 'bevestiging-nodig', download: true, klareKopie: false })
    expect(await s.saveToFile({ passphrase: ZIN })).toEqual({ kind: 'bevestiging-nodig', download: true, klareKopie: false })
    expect(await s.writeEncryptedFile('{}')).toEqual({ kind: 'bevestiging-nodig', download: true, klareKopie: false })
    // Ook de knop "Bewaar als nieuw bestand" onthoudt niets: zonder bevestiging geen bestand.
    expect(await s.saveToFile({ asNew: true })).toMatchObject({ kind: 'bevestiging-nodig', download: true })
    expect(save).not.toHaveBeenCalled()
    expect(encrypt).not.toHaveBeenCalled()
    expect(fake.downloads).toHaveLength(0)
  })

  it('met downloadConfirmed wel, met de neutrale namen', async () => {
    const fake = safariWindow()
    const s = sessieMet(createFileConnector({ window: fake.window }))
    s.newPlan()
    s.update({ ...s.snapshot().doc!.plan, kop: { ...s.snapshot().doc!.plan.kop, voornaam: 'Robinmarker' } })
    expect(await s.saveToFile({ downloadConfirmed: true })).toMatchObject({ kind: 'bewaard', native: false })
    expect(await s.saveToFile({ passphrase: ZIN, downloadConfirmed: true })).toMatchObject({ kind: 'bewaard', native: false })
    const tekst = await s.encryptForFile(ZIN)
    expect(await s.writeEncryptedFile(tekst, { downloadConfirmed: true })).toMatchObject({ kind: 'bewaard' })
    expect(fake.downloads.map((d) => d.name)).toEqual([FILE_NAME, ENCRYPTED_FILE_NAME, ENCRYPTED_FILE_NAME])
    for (const d of fake.downloads) expect(d.name).not.toContain('Robinmarker')
  })

  it('de bevestiging geldt maar voor één keer: de volgende download vraagt ze opnieuw', async () => {
    const fake = safariWindow()
    const s = sessieMet(createFileConnector({ window: fake.window }))
    s.newPlan()
    await s.saveToFile({ downloadConfirmed: true })
    expect(await s.saveToFile()).toMatchObject({ kind: 'bevestiging-nodig', download: true })
    expect(fake.downloads).toHaveLength(1)
  })

  it('met de File System Access API (een gekozen bestand): geen waarschuwing', async () => {
    const fake = chromeWindow()
    const s = sessieMet(createFileConnector({ window: fake.window }))
    s.newPlan()
    expect(await s.saveToFile()).toMatchObject({ kind: 'bewaard', native: true })
    expect(await s.saveToFile({ passphrase: ZIN })).toMatchObject({ kind: 'bewaard', native: true })
  })

  it('zonder confirmDownloads (personal): geen waarschuwing', async () => {
    const fake = safariWindow()
    const s = sessieMet(createFileConnector({ window: fake.window }), false)
    s.newPlan()
    expect(await s.saveToFile()).toMatchObject({ kind: 'bewaard', native: false })
    expect(fake.downloads).toHaveLength(1)
  })

  it('een plan uit een versleuteld bestand: één antwoord met klareKopie en download (één venster)', async () => {
    const fake = safariWindow()
    const s = sessieMet(createFileConnector({ window: fake.window }))
    s.newPlan()
    await s.saveToFile({ passphrase: ZIN, downloadConfirmed: true })
    fake.choose(await fake.downloads[0].blob.text())
    await s.openFile()
    await s.openWithPassphrase(ZIN)
    const n = fake.downloads.length
    expect(await s.saveToFile()).toEqual({ kind: 'bevestiging-nodig', download: true, klareKopie: true })
    // Alleen de klare kopie bevestigd: de download nog niet.
    expect(await s.saveToFile({ plainConfirmed: true })).toEqual({ kind: 'bevestiging-nodig', download: true, klareKopie: false })
    // Alleen de download bevestigd: de klare kopie nog niet.
    expect(await s.saveToFile({ downloadConfirmed: true })).toEqual({ kind: 'bevestiging-nodig', download: false, klareKopie: true })
    expect(fake.downloads).toHaveLength(n)
    expect(await s.saveToFile({ plainConfirmed: true, downloadConfirmed: true })).toMatchObject({ kind: 'bewaard' })
    expect(fake.downloads).toHaveLength(n + 1)
  })

  it('een connector die niets zegt over native telt als download (fail closed)', async () => {
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    vi.spyOn(files, 'capabilities').mockReturnValue({} as ReturnType<FileConnector['capabilities']>)
    const s = sessieMet(files)
    s.newPlan()
    expect(await s.saveToFile()).toMatchObject({ kind: 'bevestiging-nodig', download: true })
    expect(fake.downloads).toHaveLength(0)
  })
})

/*
 * #187, spec licentietoken §5.2 (A2): de licentie in `readonly` is een aparte vlag naast
 * `doc.readOnly` (een bestand uit een nieuwere versie). Bewerken, ongedaan maken, opnieuw doen,
 * opmerkingen en een nieuw plan worden geweigerd; openen en "Bewaren als bestand" blijven.
 */
describe('licentie in alleen-lezen (#187)', () => {
  async function metPlan() {
    const fake = chromeWindow()
    const s = session(createMemoryConnector(), createFileConnector({ window: fake.window }))
    const doc = s.newPlan()
    s.update({ ...doc.plan, kop: { ...doc.plan.kop, voornaam: 'Eerst' } })
    s.update({ ...s.snapshot().doc!.plan, kop: { ...s.snapshot().doc!.plan.kop, voornaam: 'Tweede' } })
    s.undo()
    s.addComment(doc.plan.kop.id, 'een opmerking')
    await s.flush()
    return { s, fake }
  }

  it('weigert update, ongedaan maken, opnieuw doen en opmerkingen, en zegt canUndo/canRedo false', async () => {
    const { s } = await metPlan()
    expect(s.snapshot().canUndo).toBe(true)
    s.setLicenseReadOnly(true)
    expect(s.snapshot()).toMatchObject({ canUndo: false, canRedo: false })
    const voor = s.snapshot().doc!
    const comment = (voor.meta.envelope.comments as { id: string }[])[0]!
    s.update({ ...voor.plan, kop: { ...voor.plan.kop, voornaam: 'Gewijzigd' } })
    s.undo()
    s.redo()
    s.addComment(voor.plan.kop.id, 'nog een')
    s.resolveComment(comment.id, true)
    s.deleteComment(comment.id)
    expect(s.snapshot().doc).toBe(voor)
  })

  it('weigert een nieuw plan of een startsjabloon: dat zou het bewaarde plan vervangen', async () => {
    const { s } = await metPlan()
    s.setLicenseReadOnly(true)
    const voor = s.snapshot().doc
    expect(() => s.newPlan()).toThrow()
    expect(s.snapshot().doc).toBe(voor)
  })

  it('"Bewaren als bestand" blijft werken (B-15), anders dan bij doc.readOnly', async () => {
    const { s, fake } = await metPlan()
    s.setLicenseReadOnly(true)
    expect(s.canSaveToFile()).toBe(true)
    const r = await s.saveToFile()
    expect(r.kind).toBe('bewaard')
    expect(JSON.parse(fake.text()).payload.kop.voornaam).toBe('Eerst')
    expect(s.snapshot().doc!.readOnly).toBe(false)
  })

  it('een bestand openen blijft werken', async () => {
    const { s, fake } = await metPlan()
    await s.saveToFile()
    const tekst = fake.text()
    s.setLicenseReadOnly(true)
    await s.close()
    fake.choose(tekst)
    const o = await s.openFile()
    expect(o.kind).toBe('geopend')
    expect(s.snapshot().doc!.plan.kop.voornaam).toBe('Eerst')
  })

  it('terug naar bewerken (een betere state, spec §5.3): de stapels zijn weer bruikbaar', async () => {
    const { s } = await metPlan()
    s.setLicenseReadOnly(true)
    s.setLicenseReadOnly(false)
    expect(s.snapshot().canUndo).toBe(true)
  })

  it('usePlan zet de vlag vóór de browser tekent', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const { s } = await metPlan()
    function Probe({ ro }: { ro: boolean }) {
      usePlan(s, { licenseReadOnly: ro })
      return null
    }
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => root.render(<Probe ro />))
    expect(s.snapshot().canUndo).toBe(false)
    await act(async () => root.render(<Probe ro={false} />))
    expect(s.snapshot().canUndo).toBe(true)
    act(() => root.unmount())
  })
})
