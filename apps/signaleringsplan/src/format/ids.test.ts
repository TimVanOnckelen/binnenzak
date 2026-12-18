import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { decryptRecord, encryptRecord, generateDataKey, recordAadForDocument } from '@binnenzak/core'
import { fixture } from '../../../../packages/core/src/testkit'
import { APP_ID, encryptPlanText, migrate, openEncryptedText, openText, serializePlan } from './signaleringsplan'
import { mergePlan, resolveMerge, type Keuze, type MergeResult } from './merge'
import { LIJSTEN, type SignaleringsplanPayload } from './types'
import { G, O, R, basisPlan, i, ids as idsVan, lijst, verplaats, voorbeelden, wijzig } from './merge.testkit'

/*
 * Stabiele id's (#176, AC 1; ADR-0003 punt 3; spec signaleringsplan.md §4.1 en §11.3 punt 7): elke
 * id overleeft een opslag-, export-, import-, versleutel- en samenvoegronde. Nieuwe id's komen er
 * alleen bij een plan uit een sjabloon.
 */

/** Dezelfde zin als de andere tests; minder iteraties dan de spec, alleen voor tests. */
const ZIN = 'binnenzak fixture zin één'
const SNEL = { iterations: 100_000 }

/** Alle id's van onderdelen, en apart de verwijzingen in `faseIds`. */
const onderdeelIds = (p: SignaleringsplanPayload) => [
  p.kop.id,
  ...p.fasen.flatMap((f) => [f.id, ...LIJSTEN.flatMap((l) => f[l].map((x) => x.id))]),
  ...p.contacten.map((c) => c.id),
]
const alleIds = (p: SignaleringsplanPayload) => ({ onderdelen: onderdeelIds(p), faseIds: p.contacten.map((c) => [c.id, c.faseIds]) })

const volledig = () => openText(fixture('signaleringsplan/geldig/volledig.binnenzak').text)

describe('id\'s overleven elke ronde', () => {
  it('de fixture heeft id\'s voor kop, fasen, items en contactpersonen', () => {
    const { plan } = volledig()
    expect(onderdeelIds(plan).length).toBeGreaterThan(10)
    expect(plan.contacten.some((c) => c.faseIds.length > 0)).toBe(true)
  })

  it('(a) export en import: serializePlan en openText', () => {
    const o = volledig()
    const terug = openText(serializePlan(o.plan, o.meta))
    expect(alleIds(terug.plan)).toEqual(alleIds(o.plan))
  })

  it('(b) versleuteld met een wachtwoordzin en terug', async () => {
    const o = volledig()
    const versleuteld = await encryptPlanText(serializePlan(o.plan, o.meta), ZIN, SNEL)
    for (const x of onderdeelIds(o.plan)) expect(versleuteld).not.toContain(x)
    const terug = await openEncryptedText(versleuteld, ZIN)
    expect(alleIds(terug.plan)).toEqual(alleIds(o.plan))
  })

  it('(c) opslag in IndexedDB, versleuteld met de toestelsleutel', async () => {
    const o = volledig()
    const docId = o.meta.envelope.id as string
    const aad = recordAadForDocument(APP_ID, docId)
    const key = await generateDataKey()
    const factory = new IDBFactory()
    const db = await new Promise<IDBDatabase>((ok, nok) => {
      const req = factory.open('signaleringsplan-ids-test', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('documenten')
      req.onsuccess = () => ok(req.result)
      req.onerror = () => nok(req.error)
    })
    const doe = <T>(f: (s: IDBObjectStore) => IDBRequest<T>, modus: IDBTransactionMode) =>
      new Promise<T>((ok, nok) => {
        const req = f(db.transaction('documenten', modus).objectStore('documenten'))
        req.onsuccess = () => ok(req.result)
        req.onerror = () => nok(req.error)
      })
    // Eerst versleutelen, dan bewaren (de transactie mag niet over een await heen open blijven).
    const record = await encryptRecord(key, serializePlan(o.plan, o.meta), aad)
    await doe((s) => s.put(record, docId), 'readwrite')
    const gelezen = await doe<string>((s) => s.get(docId) as IDBRequest<string>, 'readonly')
    db.close()
    for (const x of onderdeelIds(o.plan)) expect(gelezen).not.toContain(x)
    const terug = openText(await decryptRecord(key, gelezen, aad))
    expect(alleIds(terug.plan)).toEqual(alleIds(o.plan))
  })

  it('(d) migrate(1, p) laat elke id staan', () => {
    const { plan } = volledig()
    expect(alleIds(migrate(1, plan) as SignaleringsplanPayload)).toEqual(alleIds(plan))
  })

  it('(e) kopie voor iemand buiten het team: payload-id\'s blijven, de envelop-id is nieuw (§4.1)', () => {
    const o = volledig()
    const kopie = openText(serializePlan(o.plan, o.meta, { withoutCollaboration: true }))
    expect(alleIds(kopie.plan)).toEqual(alleIds(o.plan))
    expect(kopie.meta.envelope.id).not.toBe(o.meta.envelope.id)
  })

  it('(f) herordenen of verplaatsen naar een andere lijst of fase: de id blijft', () => {
    const o = volledig()
    const iid = o.plan.fasen[0].signalen[0].id
    const verplaatst = wijzig(o.plan, (p) => {
      verplaats(p, iid, p.fasen[2].id, 'triggers', 0)
      p.fasen.reverse()
    })
    const terug = openText(serializePlan(verplaatst, o.meta))
    expect(new Set(onderdeelIds(terug.plan))).toEqual(new Set(onderdeelIds(o.plan)))
    expect(terug.plan.fasen[0].triggers[0].id).toBe(iid)
  })

  it('(g) samenvoegen: elke id in het resultaat komt uit mijn of ander, ook na elke keuze', () => {
    const keuzes = (r: MergeResult, bestaan: Keuze, rest: Keuze) =>
      new Map(r.conflicten.map((k) => [k.id, k.soort === 'bestaan' || k.soort === 'geenBasis' ? bestaan : rest] as const))
    for (const v of voorbeelden()) {
      const r = mergePlan(v.input)
      const bron = new Set([...onderdeelIds(v.input.mijn), ...onderdeelIds(v.input.ander)])
      for (const [b, rest] of [['behouden', 'mijn'], ['weglaten', 'ander']] as const) {
        const klaar = resolveMerge(r, keuzes(r, b, rest))
        for (const x of onderdeelIds(klaar)) expect(bron.has(x)).toBe(true)
        // Een id die aan beide kanten bestaat, blijft ook in het resultaat (niets gaat stil verloren).
        for (const x of onderdeelIds(v.input.mijn)) if (onderdeelIds(v.input.ander).includes(x)) expect(onderdeelIds(klaar)).toContain(x)
      }
    }
  })

  it('samenvoegen van een plan met zichzelf, daarna export en import: dezelfde id\'s', () => {
    const o = volledig()
    const klaar = resolveMerge(mergePlan({ basis: o.plan, mijn: o.plan, ander: o.plan, mijnUpdatedAt: 'x', anderUpdatedAt: 'x' }), new Map())
    expect(alleIds(openText(serializePlan(klaar, o.meta)).plan)).toEqual(alleIds(o.plan))
  })
})

describe('nieuwe id\'s alleen waar de spec het zegt', () => {
  it('een plan uit een sjabloon heeft geen enkele id van het sjabloon gemeen', () => {
    const t = fixture('signaleringsplan/geldig/sjabloon.binnenzak').text
    const sjabloon = JSON.parse(t) as { id: string; payload: SignaleringsplanPayload }
    const plan = openText(t)
    expect(plan.fromTemplate).toBe(true)
    const oud = new Set([sjabloon.id, ...onderdeelIds(sjabloon.payload), ...sjabloon.payload.contacten.flatMap((c) => c.faseIds)])
    const nieuw = [plan.meta.envelope.id as string, ...onderdeelIds(plan.plan), ...plan.plan.contacten.flatMap((c) => c.faseIds)]
    for (const x of nieuw) expect(oud.has(x)).toBe(false)
  })

  it('een verwijderd item komt na samenvoegen niet terug met dezelfde id, behalve bij "behouden"', () => {
    const b = wijzig(basisPlan(), (p) => lijst(p, G, 'doen').push({ id: i(1), html: '<p>a</p>' }, { id: i(2), html: '<p>b</p>' }))
    const zonder = wijzig(b, (p) => (lijst(p, G, 'doen').length = 0))
    // F2: aan de andere kant ongewijzigd, dus weg.
    const f2 = resolveMerge(mergePlan({ basis: b, mijn: zonder, ander: b, mijnUpdatedAt: '', anderUpdatedAt: '' }), new Map())
    expect(onderdeelIds(f2)).not.toContain(i(1))
    // Aan beide kanten verwijderd: weg, ook als één kant er een nieuw item bij zette.
    const beide = resolveMerge(
      mergePlan({ basis: b, mijn: zonder, ander: wijzig(zonder, (p) => lijst(p, O, 'doen').push({ id: i(3), html: '<p>c</p>' })), mijnUpdatedAt: '', anderUpdatedAt: '' }),
      new Map(),
    )
    expect(onderdeelIds(beide)).not.toContain(i(1))
    expect(onderdeelIds(beide)).not.toContain(i(2))
    // F3: alleen met de keuze "behouden" komt hij terug.
    const gewijzigd = wijzig(b, (p) => (lijst(p, G, 'doen')[0].html = '<p>a2</p>'))
    const r = mergePlan({ basis: b, mijn: zonder, ander: gewijzigd, mijnUpdatedAt: '', anderUpdatedAt: '' })
    const f3 = r.conflicten.find((k) => k.onderdeelId === i(1))!
    expect(onderdeelIds(resolveMerge(r, new Map([[f3.id, 'weglaten']])))).not.toContain(i(1))
    expect(idsVan(lijst(resolveMerge(r, new Map([[f3.id, 'behouden']])), G, 'doen'))).toEqual([i(1)])
  })

  it('id\'s van fasen blijven bij hernoemen, van toon wisselen en herordenen', () => {
    const p = wijzig(basisPlan(), (q) => {
      q.fasen[2].naam = 'Crisis'
      q.fasen[2].toon = 'paars'
      q.fasen.reverse()
    })
    expect(idsVan(p.fasen)).toEqual([R, O, G])
  })
})
