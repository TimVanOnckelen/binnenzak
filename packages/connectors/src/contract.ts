/*
 * ALLEEN VOOR TESTS. De contractsuite die tegen elke connector draait (ADR-0002, "Wat dit vraagt
 * in de bouw"). Waarom één suite: elke connector moet zelf conflictdetectie goed doen, en een
 * gedeelde suite is de enige manier om dat af te dwingen zonder per connector te vergeten.
 *
 * Welke gevallen gelden, hangt af van `capabilities()`: een download overschrijft niets, dus
 * daar is er niets om een conflict op te detecteren. ESLint verbiedt dit bestand buiten tests.
 */
import { describe, expect, it } from 'vitest'
import { ConflictError, ConnectorError, NotFoundError, NotSupportedError } from './errors'
import type { DocumentRef, LocalStore, OpenResult, StorageConnector } from './types'

export interface ContractInstance {
  connector: StorageConnector
  /**
   * Opent wat `save` schreef. Standaard `connector.open(ref)`. Bij de terugval van `file` kan dat
   * niet (een download heeft geen handle): daar laat de test de gebruiker het bestand kiezen.
   */
  reopen?(ref: DocumentRef): Promise<OpenResult>
  cleanup?(): void | Promise<void>
}

export interface ContractOptions {
  /** ±10 MB heen en terug. Alleen waar het in een test zinvol en snel is. */
  largeText?: boolean
  /** `save(text, { id })` maakt een document met dat id (lokale opslag, geen bestand). */
  idOnCreate?: boolean
}

/** Herkenbare inhoud: mag in geen enkele fout opduiken. */
export const MARKER_TEXT = 'MARKER-inhoud-Geheime-Voornaam'
export const MARKER_NAME = 'MARKER-naam-Geheim-Kind'

const doc = (n: number | string) => JSON.stringify({ app: 'contract', n, body: MARKER_TEXT })

const unknownRef = (connector: StorageConnector): DocumentRef => ({
  connector: connector.id,
  id: 'bestaat-niet',
  name: 'bestaat-niet',
  etag: 'geen',
})

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p
  } catch (e) {
    return e
  }
  throw new Error('verwachtte een fout')
}

/** Een fout van een connector mag noch inhoud, noch een naam bevatten (ADR-0001). */
function expectNoContent(e: unknown) {
  expect(e).toBeInstanceOf(ConnectorError)
  const err = e as ConnectorError
  for (const s of [String(err), err.message, err.name, err.stack ?? '', JSON.stringify(err)]) {
    expect(s).not.toContain(MARKER_TEXT)
    expect(s).not.toContain(MARKER_NAME)
  }
}

export function runConnectorContract(
  label: string,
  create: () => ContractInstance | Promise<ContractInstance>,
  options: ContractOptions = {},
) {
  describe(`connector-contract: ${label}`, () => {
    const withInstance = (fn: (i: ContractInstance & { reopen(ref: DocumentRef): Promise<OpenResult> }) => Promise<void>) => async () => {
      const i = await create()
      const reopen = i.reopen ?? ((ref: DocumentRef) => i.connector.open(ref))
      try {
        await fn({ ...i, reopen })
      } finally {
        await i.cleanup?.()
      }
    }

    it('capabilities zijn volledig ingevuld', withInstance(async ({ connector }) => {
      const c = connector.capabilities()
      for (const k of ['list', 'delete', 'conflictDetection', 'overwrite'] as const) expect(typeof c[k]).toBe('boolean')
      // Conflictdetectie zonder overschrijven heeft geen betekenis, en omgekeerd is gevaarlijk.
      expect(c.conflictDetection).toBe(c.overwrite)
    }))

    it('save (aanmaken) en dan open geeft dezelfde tekst en een niet-lege etag', withInstance(async ({ connector, reopen }) => {
      const ref = await connector.save(doc(1), { name: MARKER_NAME })
      expect(ref.connector).toBe(connector.id)
      expect(ref.etag).toBeTruthy()
      expect(ref.id).toBeTruthy()
      // Een ref draagt nooit inhoud.
      expect(JSON.stringify(ref)).not.toContain(MARKER_TEXT)
      const opened = await reopen(ref)
      expect(opened.text).toBe(doc(1))
      expect(opened.ref.etag).toBeTruthy()
    }))

    it('UTF-8: emoji, surrogaatparen, accenten en regeleinden komen byte-gelijk terug', withInstance(async ({ connector, reopen }) => {
      const text = JSON.stringify({ t: 'Zo\u00eb \u{1F600} \u{1D11E} \u2028 \u00e9 e\u0301 \u201cx\u201d\n\r\n\t', zwj: '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}' }) + '\n'
      const ref = await connector.save(text, { name: 'utf8' })
      const opened = await reopen(ref)
      expect(opened.text).toBe(text)
      expect(new TextEncoder().encode(opened.text)).toEqual(new TextEncoder().encode(text))
    }))

    if (options.largeText) {
      it('een grote tekst (±10 MB) komt heel terug', withInstance(async ({ connector, reopen }) => {
        const text = JSON.stringify({ big: 'é'.repeat(5_000_000) })
        const ref = await connector.save(text, { name: 'groot' })
        const opened = await reopen(ref)
        expect(opened.text.length).toBe(text.length)
        expect(opened.text === text).toBe(true)
      }), 30_000)
    }

    it('open van een onbekende ref geeft NotFoundError, zonder inhoud', withInstance(async ({ connector }) => {
      const e = await caught(connector.open(unknownRef(connector)))
      expect(e).toBeInstanceOf(NotFoundError)
      expectNoContent(e)
    }))

    describe('overschrijven en conflicten', () => {
      it('save met de huidige etag geeft een nieuwe etag; open geeft de nieuwe tekst', withInstance(async ({ connector, reopen }) => {
        if (!connector.capabilities().overwrite) return
        const r1 = await connector.save(doc(1), { name: MARKER_NAME })
        const r2 = await connector.save(doc(2), { ref: r1, ifMatch: r1.etag })
        expect(r2.id).toBe(r1.id)
        expect(r2.etag).toBeTruthy()
        expect(r2.etag).not.toBe(r1.etag)
        expect((await reopen(r2)).text).toBe(doc(2))
      }))

      it('acceptatiecriterium: save met een verouderde ifMatch geeft ConflictError en laat de inhoud ongemoeid', withInstance(async ({ connector, reopen }) => {
        if (!connector.capabilities().conflictDetection) return
        const r1 = await connector.save(doc(1), { name: MARKER_NAME })
        const r2 = await connector.save(doc(2), { ref: r1, ifMatch: r1.etag })
        const e = await caught(connector.save(doc(3), { ref: r2, ifMatch: r1.etag }))
        expect(e).toBeInstanceOf(ConflictError)
        expectNoContent(e)
        const opened = await reopen(r2)
        expect(opened.text).toBe(doc(2))
        expect(opened.ref.etag).toBe(r2.etag)
      }))

      it('save zonder ifMatch op een bestaand document geeft ConflictError (alleen aanmaken)', withInstance(async ({ connector, reopen }) => {
        if (!connector.capabilities().overwrite) return
        const r1 = await connector.save(doc(1), { name: MARKER_NAME })
        const e = await caught(connector.save(doc(2), { ref: r1 }))
        expect(e).toBeInstanceOf(ConflictError)
        expectNoContent(e)
        expect((await reopen(r1)).text).toBe(doc(1))
      }))

      it('zonder conflictdetectie: elke save is een apart document en overschrijft niets', withInstance(async ({ connector, reopen }) => {
        if (connector.capabilities().overwrite) return
        const r1 = await connector.save(doc(1), { name: MARKER_NAME })
        // Ook met een ref en een (verouderde) ifMatch: er wordt niets overschreven.
        const r2 = await connector.save(doc(2), { ref: r1, ifMatch: 'verouderd' })
        expect(r2.id).not.toBe(r1.id)
        expect((await reopen(r1)).text).toBe(doc(1))
        expect((await reopen(r2)).text).toBe(doc(2))
      }))
    })

    if (options.idOnCreate) {
      it('aanmaken met een bestaand id geeft ConflictError', withInstance(async ({ connector, reopen }) => {
        const r1 = await connector.save(doc(1), { id: 'vast-id', name: MARKER_NAME })
        expect(r1.id).toBe('vast-id')
        const e = await caught(connector.save(doc(2), { id: 'vast-id', name: MARKER_NAME }))
        expect(e).toBeInstanceOf(ConflictError)
        expectNoContent(e)
        expect((await reopen(r1)).text).toBe(doc(1))
      }))
    }

    describe('list en delete', () => {
      it('list geeft refs zonder inhoud, of NotSupportedError', withInstance(async ({ connector }) => {
        if (!connector.capabilities().list) {
          const e = await caught(connector.list())
          expect(e).toBeInstanceOf(NotSupportedError)
          return
        }
        expect(await connector.list()).toEqual([])
        const a = await connector.save(doc('a'), { name: 'a' })
        const b = await connector.save(doc('b'), { name: 'b' })
        const refs = await connector.list()
        expect(refs.map((r) => r.id).sort()).toEqual([a.id, b.id].sort())
        expect(JSON.stringify(refs)).not.toContain(MARKER_TEXT)
        for (const r of refs) expect(r.etag).toBe(r.id === a.id ? a.etag : b.etag)
      }))

      it('delete verwijdert, of geeft NotSupportedError', withInstance(async ({ connector }) => {
        const ref = await connector.save(doc(1), { name: MARKER_NAME })
        if (!connector.capabilities().delete) {
          const e = await caught(connector.delete(ref))
          expect(e).toBeInstanceOf(NotSupportedError)
          return
        }
        await connector.delete(ref)
        const e = await caught(connector.open(ref))
        expect(e).toBeInstanceOf(NotFoundError)
        expectNoContent(e)
        // Een verwijderd document overschrijven met de oude etag is een conflict, geen aanmaken.
        const c = await caught(connector.save(doc(2), { ref, ifMatch: ref.etag }))
        expect(c).toBeInstanceOf(ConflictError)
      }))

      it('delete van een onbekende ref geeft NotFoundError', withInstance(async ({ connector }) => {
        if (!connector.capabilities().delete) return
        const e = await caught(connector.delete(unknownRef(connector)))
        expect(e).toBeInstanceOf(NotFoundError)
        expectNoContent(e)
      }))
    })
  })
}

export interface LocalStoreInstance {
  store: LocalStore
  /** Een tweede instantie op dezelfde opslag: een tweede tabblad. */
  second(): LocalStore | Promise<LocalStore>
  cleanup?(): void | Promise<void>
}

/** Wat de app bovenop het contract van de lokale opslag nodig heeft (usePlanStore, migratie). */
export function runLocalStoreContract(label: string, create: () => LocalStoreInstance | Promise<LocalStoreInstance>) {
  describe(`lokale opslag: ${label}`, () => {
    const withStore = (fn: (i: LocalStoreInstance) => Promise<void>) => async () => {
      const i = await create()
      try {
        await fn(i)
      } finally {
        await i.cleanup?.()
      }
    }

    it('twee tabbladen: een save met een oude etag in het tweede geeft ConflictError', withStore(async ({ store, second }) => {
      const other = await second()
      const r1 = await store.save(doc(1), { id: 'plan', name: 'p' })
      const seen = await other.open(r1)
      await store.save(doc(2), { ref: r1, ifMatch: r1.etag })
      const e = await caught(other.save(doc(3), { ref: seen.ref, ifMatch: seen.ref.etag }))
      expect(e).toBeInstanceOf(ConflictError)
      expect((await store.open(r1)).text).toBe(doc(2))
    }))

    it('meta: zetten, lezen en wissen met undefined', withStore(async ({ store }) => {
      expect(await store.getMeta('current')).toBeUndefined()
      await store.setMeta({ current: 'a', marker: true })
      expect(await store.getMeta('current')).toBe('a')
      expect(await store.getMeta('marker')).toBe(true)
      await store.setMeta({ current: undefined })
      expect(await store.getMeta('current')).toBeUndefined()
    }))

    it('saveAtomic: document, meta, verwijderen en back-ups in één stap', withStore(async ({ store }) => {
      const old = await store.save(doc('oud'), { id: 'oud', name: 'oud' })
      const ref = await store.saveAtomic(doc('nieuw'), { id: 'nieuw', name: 'n' }, {
        meta: { current: 'nieuw' },
        remove: [{ id: 'oud', etag: old.etag }],
        backups: [{ text: `{kapot ${MARKER_TEXT}`, reason: 'geen-json' }],
      })
      expect((await store.open(ref)).text).toBe(doc('nieuw'))
      expect(await store.getMeta('current')).toBe('nieuw')
      expect(await caught(store.open(old))).toBeInstanceOf(NotFoundError)
      const backups = await store.listBackups()
      expect(backups).toHaveLength(1)
      expect(backups[0]).toMatchObject({ text: `{kapot ${MARKER_TEXT}`, reason: 'geen-json' })
    }))

    it('saveAtomic die faalt (conflict), verandert niets: geen meta, niets verwijderd, geen back-up', withStore(async ({ store }) => {
      await store.save(doc('a'), { id: 'a', name: 'a' })
      const keep = await store.save(doc('b'), { id: 'b', name: 'b' })
      const e = await caught(store.saveAtomic(doc('x'), { id: 'a', name: 'a' }, {
        meta: { current: 'a' },
        remove: [{ id: 'b', etag: keep.etag }],
        backups: [{ text: 'x', reason: 'r' }],
      }))
      expect(e).toBeInstanceOf(ConflictError)
      expect(await store.getMeta('current')).toBeUndefined()
      expect((await store.open(keep)).text).toBe(doc('b'))
      expect(await store.listBackups()).toEqual([])
    }))

    it('saveAtomic weigert een document te verwijderen dat een ander tabblad intussen bewaarde', withStore(async ({ store, second }) => {
      const other = await second()
      const old = await store.save(doc('oud'), { id: 'oud', name: 'oud' })
      const newer = await other.save(doc('oud, elders gewijzigd'), { ref: old, ifMatch: old.etag })
      const e = await caught(store.saveAtomic(doc('nieuw'), { id: 'nieuw', name: 'n' }, {
        meta: { current: 'nieuw' },
        remove: [{ id: 'oud', etag: old.etag }],
      }))
      expect(e).toBeInstanceOf(ConflictError)
      expect((await store.open(newer)).text).toBe(doc('oud, elders gewijzigd'))
      expect(await caught(store.open({ ...newer, id: 'nieuw' }))).toBeInstanceOf(NotFoundError)
      expect(await store.getMeta('current')).toBeUndefined()
    }))

    it('saveAtomic: een document dat intussen weg is, verwijderen is een conflict en verandert niets', withStore(async ({ store, second }) => {
      // Een ander tabblad verving het document al: ons beeld van de opslag is verouderd.
      const other = await second()
      const old = await store.save(doc('oud'), { id: 'oud', name: 'oud' })
      await other.delete(old)
      const e = await caught(store.saveAtomic(doc(1), { id: 'n', name: 'n' }, { meta: { current: 'n' }, remove: [{ id: 'oud', etag: old.etag }] }))
      expect(e).toBeInstanceOf(ConflictError)
      expect(await store.list()).toEqual([])
      expect(await store.getMeta('current')).toBeUndefined()
    }))

    it('metaEquals: current verzetten lukt alleen als current nog is wat de oproeper zag', withStore(async ({ store, second }) => {
      // Twee tabbladen starten allebei leeg (current afwezig). A bewaart eerst.
      const other = await second()
      const a = await other.saveAtomic(doc('A'), { id: 'a', name: 'a' }, { meta: { current: 'a' }, metaEquals: { current: undefined } })
      // B denkt nog dat er niets is: geen stille vervanging van A.
      const e = await caught(store.saveAtomic(doc('B'), { id: 'b', name: 'b' }, { meta: { current: 'b' }, metaEquals: { current: undefined } }))
      expect(e).toBeInstanceOf(ConflictError)
      expect(await store.getMeta('current')).toBe('a')
      expect((await store.list()).map((r) => r.id)).toEqual(['a'])
      // Met de juiste verwachting lukt het wel, en verdwijnt A in dezelfde stap.
      await store.saveAtomic(doc('B'), { id: 'b', name: 'b' }, { meta: { current: 'b' }, metaEquals: { current: 'a' }, remove: [{ id: 'a', etag: a.etag }] })
      expect(await store.getMeta('current')).toBe('b')
      expect((await store.list()).map((r) => r.id)).toEqual(['b'])
      // Een verkeerde verwachting bij commit verandert ook niets.
      await expect(store.commit({ metaEquals: { current: 'a' }, meta: { current: undefined } })).rejects.toBeInstanceOf(ConflictError)
      expect(await store.getMeta('current')).toBe('b')
    }))

    it('deleteBackup verwijdert één back-up en laat de rest staan', withStore(async ({ store, second }) => {
      await store.commit({ backups: [{ text: `een ${MARKER_TEXT}`, reason: 'geen-json' }, { text: 'twee', reason: 'ongeldig' }] })
      const [first, rest] = await store.listBackups()
      await store.deleteBackup(first.id)
      expect((await store.listBackups()).map((b) => b.text)).toEqual(['twee'])
      // Al weg (bv. door een ander tabblad): geen fout.
      const other = await second()
      await other.deleteBackup(first.id)
      await store.deleteBackup(rest.id)
      expect(await store.listBackups()).toEqual([])
    }))

    it('B-32: hoogstens 3 back-ups, de oudste valt weg (commit en moveToBackup)', withStore(async ({ store }) => {
      await store.commit({ backups: [1, 2, 3, 4].map((n) => ({ text: `b${n}`, reason: 'ongeldig' })) })
      expect((await store.listBackups()).map((b) => b.text)).toEqual(['b2', 'b3', 'b4'])
      await store.commit({ backups: [{ text: 'b5', reason: 'ongeldig' }] })
      expect((await store.listBackups()).map((b) => b.text)).toEqual(['b3', 'b4', 'b5'])
      const ref = await store.saveAtomic('doc', { id: 'x', name: 'x' }, {})
      await store.moveToBackup(ref, 'ongeldig')
      expect((await store.listBackups()).map((b) => b.text)).toEqual(['b4', 'b5', 'doc'])
    }))

    it('B-32: een trim wordt gemeld (alleen het aantal), een afmelding stopt dat, en zonder trim blijft het stil', withStore(async ({ store }) => {
      const seen: number[] = []
      const off = store.onBackupsTrimmed((n) => seen.push(n))
      await store.commit({ backups: [1, 2, 3].map((n) => ({ text: `b${n}`, reason: 'ongeldig' })) })
      expect(seen).toEqual([])
      await store.commit({ backups: [{ text: 'b4', reason: 'ongeldig' }] })
      expect(seen).toEqual([1])
      const ref = await store.saveAtomic('doc', { id: 'x', name: 'x' }, {})
      await store.moveToBackup(ref, 'ongeldig')
      expect(seen).toEqual([1, 1])
      off()
      await store.commit({ backups: [{ text: 'b6', reason: 'ongeldig' }] })
      expect(seen).toEqual([1, 1])
    }))

    it('B-32: een mislukte stap meldt geen trim', withStore(async ({ store }) => {
      await store.commit({ backups: [1, 2, 3].map((n) => ({ text: `b${n}`, reason: 'ongeldig' })), meta: { vlag: true } })
      const seen: number[] = []
      store.onBackupsTrimmed((n) => seen.push(n))
      await caught(store.commit({ backups: [{ text: 'b4', reason: 'ongeldig' }], metaAbsent: ['vlag'] }))
      expect(seen).toEqual([])
      expect((await store.listBackups()).map((b) => b.text)).toEqual(['b1', 'b2', 'b3'])
    }))

    it('metaAbsent: een gezette sleutel laat de hele stap mislukken', withStore(async ({ store, second }) => {
      const other = await second()
      await other.setMeta({ eenmalig: true })
      const e = await caught(store.saveAtomic(doc(1), { id: 'x', name: 'x' }, { metaAbsent: ['eenmalig'], meta: { current: 'x' }, backups: [{ text: 't', reason: 'r' }] }))
      expect(e).toBeInstanceOf(ConflictError)
      expect(await store.list()).toEqual([])
      expect(await store.getMeta('current')).toBeUndefined()
      expect(await store.listBackups()).toEqual([])
      await expect(store.commit({ metaAbsent: ['eenmalig'], meta: { a: 1 } })).rejects.toBeInstanceOf(ConflictError)
      expect(await store.getMeta('a')).toBeUndefined()
      await store.commit({ metaAbsent: ['ander'], meta: { a: 1 } })
      expect(await store.getMeta('a')).toBe(1)
    }))

    it('commit: back-ups en meta zonder document, atomair', withStore(async ({ store }) => {
      const keep = await store.save(doc('b'), { id: 'b', name: 'b' })
      await store.commit({ meta: { marker: true }, backups: [{ text: 'ruw', reason: 'geen-json' }] })
      expect(await store.getMeta('marker')).toBe(true)
      expect((await store.listBackups()).map((b) => b.text)).toEqual(['ruw'])
      const e = await caught(store.commit({ meta: { marker: false }, remove: [{ id: 'b', etag: 'oud' }], backups: [{ text: 'x', reason: 'r' }] }))
      expect(e).toBeInstanceOf(ConflictError)
      expect(await store.getMeta('marker')).toBe(true)
      expect((await store.listBackups()).map((b) => b.text)).toEqual(['ruw'])
      expect((await store.open(keep)).text).toBe(doc('b'))
    }))

    // #76: de migratie draait een record terug met `commit({ remove })`, als voorwaardelijke
    // delete. Een tussentijdse save van een ander tabblad mag daarbij nooit verdwijnen.
    it('commit({ remove }) verwijdert alleen met de huidige etag, en laat een save van een ander tabblad staan', withStore(async ({ store, second }) => {
      const other = await second()
      const mine = await store.save(doc('a'), { id: 'a', name: 'a' })
      const theirs = await other.save(doc('a, elders gewijzigd'), { ref: mine, ifMatch: mine.etag })
      const e = await caught(store.commit({ remove: [{ id: 'a', etag: mine.etag }], meta: { m: 1 } }))
      expect(e).toBeInstanceOf(ConflictError)
      expect((await store.open(theirs)).text).toBe(doc('a, elders gewijzigd'))
      expect(await store.getMeta('m')).toBeUndefined()
      // Met de etag van de laatste save lukt het wel.
      await store.commit({ remove: [{ id: 'a', etag: theirs.etag }] })
      expect(await store.list()).toEqual([])
      // Al weg: ook een conflict, geen stille no-op.
      expect(await caught(store.commit({ remove: [{ id: 'a', etag: theirs.etag }] }))).toBeInstanceOf(ConflictError)
    }))

    it('moveToBackup bewaart de ruwe tekst ongewijzigd en haalt het document weg',withStore(async ({ store }) => {
      const raw = `\uFEFF{"kapot": "${MARKER_TEXT}" \u{1F600}`
      const ref = await store.save(raw, { id: 'kapot', name: 'k' })
      await store.setMeta({ current: 'kapot' })
      await store.moveToBackup(ref, 'geen-json', ['current'])
      expect(await caught(store.open(ref))).toBeInstanceOf(NotFoundError)
      expect(await store.getMeta('current')).toBeUndefined()
      const [b] = await store.listBackups()
      expect(b.text).toBe(raw)
      expect(b.reason).toBe('geen-json')
      expect(typeof b.at).toBe('string')
    }))

    it('moveToBackup van een onbekend document geeft NotFoundError en verandert niets', withStore(async ({ store }) => {
      await store.setMeta({ current: 'x' })
      const e = await caught(store.moveToBackup({ connector: store.id, id: 'x', name: 'x', etag: 'x' }, 'r', ['current']))
      expect(e).toBeInstanceOf(NotFoundError)
      expect(await store.getMeta('current')).toBe('x')
      expect(await store.listBackups()).toEqual([])
    }))

    it('replaceTexts vervangt alle teksten en meta in één stap, met dezelfde etags (#12)', withStore(async ({ store }) => {
      const a = await store.save(doc('a'), { id: 'a', name: 'a' })
      const b = await store.save(doc('b'), { id: 'b', name: 'b' })
      await store.commit({ backups: [{ text: 'b1', reason: 'r' }, { text: 'b2', reason: 'r' }] })
      const bks = await store.listBackups()
      await store.replaceTexts({
        docs: [{ id: 'a', etag: a.etag, text: 'A' }, { id: 'b', etag: b.etag, text: 'B' }],
        backups: bks.map((x) => ({ id: x.id, text: x.text.toUpperCase() })),
        meta: { vlag: true },
        metaAbsent: ['vlag'],
      })
      const ra = await store.open(a)
      expect(ra.text).toBe('A')
      expect(ra.ref.etag).toBe(a.etag)
      expect((await store.open(b)).text).toBe('B')
      expect((await store.listBackups()).map((x) => [x.id, x.text, x.reason])).toEqual(bks.map((x) => [x.id, x.text.toUpperCase(), 'r']))
      expect(await store.getMeta('vlag')).toBe(true)
      // Een ander tabblad bewaart met de oude etag: dat lukt nog (de inhoud veranderde niet).
      await store.save(doc('a2'), { ref: a, ifMatch: a.etag })
    }))

    it('replaceTexts: een gewijzigde etag, een extra of ontbrekend document, of een verdwenen back-up verandert niets', withStore(async ({ store, second }) => {
      const other = await second()
      const a = await store.save(doc('a'), { id: 'a', name: 'a' })
      await store.commit({ backups: [{ text: 'b1', reason: 'r' }] })
      const [bk] = await store.listBackups()
      const full = () => ({ docs: [{ id: 'a', etag: a.etag, text: 'A' }], backups: [{ id: bk.id, text: 'B' }], meta: { vlag: true } })
      const unchanged = async () => {
        expect((await store.open(a)).text).not.toBe('A')
        expect((await store.listBackups()).map((x) => x.text)).not.toContain('B')
        expect(await store.getMeta('vlag')).toBeUndefined()
      }
      // Een document dat de oproeper niet kent (een ander tabblad maakte het net aan).
      const extra = await other.save(doc('x'), { id: 'x', name: 'x' })
      await expect(store.replaceTexts(full())).rejects.toBeInstanceOf(ConflictError)
      await unchanged()
      await other.delete(extra)
      // Een document dat er niet (meer) is.
      await expect(store.replaceTexts({ ...full(), docs: [...full().docs, { id: 'weg', etag: 'e', text: 'W' }] })).rejects.toBeInstanceOf(ConflictError)
      await unchanged()
      // Een back-up die er niet is: nooit terugzetten.
      await expect(store.replaceTexts({ ...full(), backups: [...full().backups, { id: 9999, text: 'X' }] })).rejects.toBeInstanceOf(ConflictError)
      await unchanged()
      // Een gewijzigde etag.
      const a2 = await other.save(doc('a gewijzigd'), { ref: a, ifMatch: a.etag })
      await expect(store.replaceTexts(full())).rejects.toBeInstanceOf(ConflictError)
      expect((await store.open(a2)).text).toBe(doc('a gewijzigd'))
      // Een back-up die intussen verwijderd werd.
      await other.deleteBackup(bk.id)
      await expect(store.replaceTexts({ ...full(), docs: [{ id: 'a', etag: a2.etag, text: 'A' }] })).rejects.toBeInstanceOf(ConflictError)
      expect(await store.listBackups()).toEqual([])
      expect(await store.getMeta('vlag')).toBeUndefined()
    }))

    it('replaceTexts: metaAbsent en metaEquals zoals bij commit', withStore(async ({ store }) => {
      await store.setMeta({ vlag: true, sleutel: 'oud' })
      await expect(store.replaceTexts({ docs: [], backups: [], meta: { x: 1 }, metaAbsent: ['vlag'] })).rejects.toBeInstanceOf(ConflictError)
      await expect(store.replaceTexts({ docs: [], backups: [], meta: { x: 1 }, metaEquals: { sleutel: 'nieuw' } })).rejects.toBeInstanceOf(ConflictError)
      expect(await store.getMeta('x')).toBeUndefined()
      await store.replaceTexts({ docs: [], backups: [], meta: { x: 1 }, metaEquals: { sleutel: 'oud' } })
      expect(await store.getMeta('x')).toBe(1)
    }))

    it('clear wist documenten, back-ups en meta', withStore(async ({ store }) => {
      const ref = await store.saveAtomic(doc(1), { id: 'a', name: 'a' }, { meta: { current: 'a' }, backups: [{ text: 'x', reason: 'r' }] })
      await store.clear()
      expect(await caught(store.open(ref))).toBeInstanceOf(NotFoundError)
      expect(await store.getMeta('current')).toBeUndefined()
      expect(await store.listBackups()).toEqual([])
    }))
  })
}
