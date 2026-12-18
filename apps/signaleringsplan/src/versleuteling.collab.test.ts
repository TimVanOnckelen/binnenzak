import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { createAppKeyring, createFileConnector } from '@binnenzak/connectors'
import { commentsOf, historyOf } from './collab'
import { APP_ID } from './format/signaleringsplan'
import { ALLE_MARKERINGEN, M, metMarkeringen, testSession } from './test/markeerplan'
import { safariWindow } from './test/fakeFiles'

/*
 * #178, acceptatiecriterium 1 (ADR-0012, spec §3.6): geschiedenis en opmerkingen worden bewaard en
 * teruggelezen (lokaal en als bestand), en staan in een versleuteld bestand alleen in de
 * ciphertext: de leesbare envelop heeft `history: []`, `comments: []` en `lock: null`, en bevat
 * geen markeertekst en geen auteursnaam. PBKDF2 draait met de echte 600 000 iteraties (B-25).
 */

const ZIN = 'vier losse woorden hier'

/** Een sessie met een plan, een geschiedenisregel en een opmerking met markeertekst. */
function sessieMetSamenwerking(store?: Parameters<typeof testSession>[1]) {
  const fake = safariWindow()
  const ts = testSession(createFileConnector({ window: fake.window }), store)
  ts.session.newPlan()
  ts.session.setAuthor(M.auteur)
  ts.session.update(metMarkeringen(ts.session.snapshot().doc!.plan))
  const plan = ts.session.snapshot().doc!.plan
  ts.session.addComment(plan.fasen[0]!.signalen[0]!.id, `${M.opmerking} over ${M.contactNaam}`)
  const meta = ts.session.snapshot().doc!.meta
  expect(historyOf(meta).map((e) => e.summary)).toEqual(['Plan bewerkt', 'Opmerking geplaatst'])
  expect(commentsOf(meta)).toHaveLength(1)
  return { ...ts, fake, history: historyOf(meta), comments: commentsOf(meta) }
}

describe('geschiedenis en opmerkingen bewaren en teruglezen', () => {
  it('(a) lokaal, versleuteld met de toestelsleutel: na een herstart gelijk', async () => {
    const factory = new IDBFactory()
    const k1 = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
    const a = sessieMetSamenwerking(k1.store)
    await a.session.flush()
    k1.store.close()

    const k2 = createAppKeyring({ app: APP_ID, indexedDB: factory, webauthn: null })
    const b = testSession(createFileConnector({ window: safariWindow().window }), k2.store)
    const doc = await b.session.start()
    expect(historyOf(doc!.meta)).toEqual(a.history)
    expect(commentsOf(doc!.meta)).toEqual(a.comments)
    k2.store.close()
  })

  it('(b) onversleuteld als bestand: openen geeft dezelfde geschiedenis en opmerkingen', async () => {
    const a = sessieMetSamenwerking()
    await a.session.saveToFile()
    const text = await a.fake.downloads[0]!.blob.text()

    const fake = safariWindow()
    const b = testSession(createFileConnector({ window: fake.window }))
    fake.choose(text)
    const o = await b.session.openFile()
    expect(o.kind).toBe('geopend')
    if (o.kind !== 'geopend') return
    expect(historyOf(o.doc.meta)).toEqual(a.history)
    expect(commentsOf(o.doc.meta)).toEqual(a.comments)
  })

  it('(c) versleuteld bestand: niets leesbaar in de envelop, na ontsleutelen alles terug', async () => {
    const a = sessieMetSamenwerking()
    const text = await a.session.encryptForFile(ZIN)
    const env = JSON.parse(text) as Record<string, unknown>
    expect(env.history).toEqual([])
    expect(env.comments).toEqual([])
    expect(env.lock).toBeNull()
    expect(env.encryption).not.toBeNull()
    for (const m of ALLE_MARKERINGEN) expect(text).not.toContain(m)
    expect(text).not.toContain('Plan bewerkt')
    expect(text).not.toContain('Opmerking geplaatst')

    const fake = safariWindow()
    const b = testSession(createFileConnector({ window: fake.window }))
    fake.choose(text)
    expect((await b.session.openFile()).kind).toBe('wachtwoordzin')
    const o = await b.session.openWithPassphrase(ZIN)
    expect(historyOf(o.doc.meta)).toEqual(a.history)
    expect(commentsOf(o.doc.meta)).toEqual(a.comments)
    expect(o.doc.encryptedOrigin).toBe(true)
  })
})
