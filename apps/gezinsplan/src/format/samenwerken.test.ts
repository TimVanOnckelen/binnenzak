import { describe, expect, it } from 'vitest'
import { writeEnvelope, type Comment, type Envelope, type HistoryEntry } from '@binnenzak/core'
import { fixture } from '../../../../packages/core/src/testkit'
import { commentsOf, historyOf, mergeDocumentMeta, newDocumentMeta, nodeLabels, openEnvelopeValue, openText, serializePlan, withCollaboration } from './gezinsplan'
import { emptyPlan } from '../model'

const SECRET = 'Geheime opmerking Sam'
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
let counter = 5000
const newId = () => uuid(counter++)

const comment = (n: number, nodeId: string, extra: Partial<Comment> = {}): Comment => ({
  id: uuid(n), nodeId, by: 'An', at: '2026-01-01T10:00:00Z', text: SECRET, resolved: false, ...extra,
})
const entry = (by: string | null, minute: number): HistoryEntry => ({ by, at: `2026-01-01T10:0${minute}:00Z`, summary: 'Plan bewerkt' })

describe('#24 migratie v1 naar v2', () => {
  it('neemt opmerkingen en geschiedenis mee en houdt nodeId-verwijzingen heel', () => {
    const env = JSON.parse(fixture('oud/dubbele-ids.binnenzak').text) as Envelope
    const person = (env.payload as { familyMember: { id: string } }).familyMember.id
    const detail = uuid(35)
    env.comments = [comment(1, person), comment(2, detail)]
    env.history = [entry('An', 1)]
    const opened = openEnvelopeValue(env, { newId })
    expect(opened.migratedFrom).toBe(1)
    expect(commentsOf(opened.meta).map((c) => c.id)).toEqual([uuid(1), uuid(2)])
    expect(historyOf(opened.meta)).toEqual([entry('An', 1)])
    // Het eerste onderdeel met een dubbel id houdt het id, dus de opmerkingen wijzen nog ergens heen.
    const ids = nodeLabels(opened.plan)
    for (const c of commentsOf(opened.meta)) expect(ids.has(c.nodeId)).toBe(true)
  })

  it('schrijft opmerkingen terug in het bestand', () => {
    const opened = openText(fixture('geldig/plan-v2.binnenzak').text)
    const meta = withCollaboration(opened.meta, [entry('An', 1)], [comment(1, opened.plan.familyMember.id)])
    const text = serializePlan(opened.plan, meta)
    const back = openText(text)
    expect(commentsOf(back.meta)).toHaveLength(1)
    expect(historyOf(back.meta)).toHaveLength(1)
  })
})

describe('#24 samenvoegen', () => {
  it('behoudt opmerkingen en geschiedenis van beide kanten', () => {
    const node = emptyPlan().familyMember.id
    const base = newDocumentMeta()
    const ours = withCollaboration(base, [entry('An', 1)], [comment(1, node)])
    const theirs = withCollaboration(base, [entry('An', 1), entry('Bo', 2)], [comment(1, node, { resolved: true }), comment(2, node, { by: 'Bo' })])
    const merged = mergeDocumentMeta(ours, theirs)
    expect(commentsOf(merged).map((c) => [c.id, c.resolved])).toEqual([[uuid(1), true], [uuid(2), false]])
    expect(historyOf(merged).map((e) => e.by)).toEqual(['An', 'Bo'])
  })
})

describe('#24 export zonder opmerkingen', () => {
  const plan = emptyPlan()
  const meta = withCollaboration(newDocumentMeta(), [entry('An', 1)], [comment(1, plan.familyMember.id)])

  it('neemt opmerkingen standaard mee', () => {
    expect(serializePlan(plan, meta)).toContain(SECRET)
  })
  it('laat opmerkingen en geschiedenis weg op verzoek, en het bestand blijft geldig', () => {
    const text = serializePlan(plan, meta, { withoutCollaboration: true })
    expect(text).not.toContain(SECRET)
    const back = openText(text)
    expect(commentsOf(back.meta)).toEqual([])
    expect(historyOf(back.meta)).toEqual([])
    // De envelop zelf is nog bruikbaar met writeEnvelope.
    expect(() => writeEnvelope(JSON.parse(text) as Envelope)).not.toThrow()
  })
})

describe('#24 opmerkingen nooit leesbaar naast een versleutelde payload (spec §8 punt 7)', () => {
  it('weigert te schrijven, zonder inhoud in de fout', () => {
    const plan = emptyPlan()
    const base = withCollaboration(newDocumentMeta(), [], [comment(1, plan.familyMember.id)])
    const meta = { ...base, envelope: { ...base.envelope, encryption: { alg: 'AES-GCM', kdf: null, params: {}, iv: 'x', keyRef: null } } }
    expect(() => serializePlan(plan, meta)).toThrow(expect.objectContaining({ name: 'PlaintextCollaborationError' }))
    expect(() => serializePlan(plan, meta)).not.toThrow(SECRET)
  })
})
