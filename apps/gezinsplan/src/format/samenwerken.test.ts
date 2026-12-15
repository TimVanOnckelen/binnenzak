import { describe, expect, it } from 'vitest'
import { removeComment, visibleComments, writeEnvelope, type Comment, type Envelope, type HistoryEntry } from '@binnenzak/core'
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

  it('een opmerking bij het tweede exemplaar van een dubbel id wijst na migratie naar het eerste', () => {
    // Gedrag dat we bewust vastleggen: bij dubbele id's houdt het eerste onderdeel (hier de persoon)
    // het id en krijgt elk later exemplaar een nieuw id. Een opmerking kan niet weten welk
    // exemplaar ze bedoelde, dus ze blijft bij het eerste hangen. Er gaat niets verloren.
    const env = JSON.parse(fixture('oud/dubbele-ids.binnenzak').text) as Envelope
    const dubbel = uuid(34)
    const detailDubbel = uuid(35)
    env.comments = [comment(1, dubbel), comment(2, detailDubbel)]
    const opened = openEnvelopeValue(env, { newId })
    expect(opened.plan.familyMember.id).toBe(dubbel)
    const wonen = opened.plan.aspects[0]
    expect(wonen.id).not.toBe(dubbel)
    expect(wonen.details[0].id).toBe(detailDubbel)
    expect(wonen.details[1].id).not.toBe(detailDubbel)
    const c = commentsOf(opened.meta)
    expect(c.map((x) => x.nodeId)).toEqual([dubbel, detailDubbel])
    expect(nodeLabels(opened.plan).get(c[0].nodeId)).toBe('Sam')
    expect(nodeLabels(opened.plan).get(c[1].nodeId)).toBe('Wonen')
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

// Dekt enkel het samenvoegpad (beide versies in het geheugen). Een oudere kopie die opent zonder
// lopende versie wordt niet samengevoegd en bevat de tekst nog; de UI belooft daarom niets meer.
describe('#93 verwijderde opmerking komt niet terug bij samenvoegen', () => {
  it('een ouder bestand van hetzelfde document brengt de verwijderde tekst niet terug', () => {
    const opened = openText(fixture('geldig/plan-v2.binnenzak').text)
    const person = opened.plan.familyMember.id
    const ouder = withCollaboration(opened.meta, [], [comment(1, person), comment(2, person, { text: 'blijft' })])
    // Verwijderen in de lopende versie, en bewaren.
    const nu = withCollaboration(ouder, [], removeComment(commentsOf(ouder), uuid(1), '2026-02-01T10:00:00Z'))
    // Daarna opent iemand het oudere bestand: usePlanStore.replace roept mergeDocumentMeta(geopend, lopend) op.
    const terugOpen = openText(serializePlan(opened.plan, ouder))
    const merged = mergeDocumentMeta(terugOpen.meta, nu)
    expect(visibleComments(commentsOf(merged)).map((c) => c.id)).toEqual([uuid(2)])
    const text = serializePlan(opened.plan, merged)
    expect(text).not.toContain(SECRET)
    // En ook na nog eens openen en samenvoegen in de andere richting.
    expect(serializePlan(opened.plan, mergeDocumentMeta(nu, terugOpen.meta))).not.toContain(SECRET)
    expect(visibleComments(commentsOf(openText(text).meta)).map((c) => c.id)).toEqual([uuid(2)])
  })
})
