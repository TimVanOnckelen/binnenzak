import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT, newEnvelope, writeEnvelope, type Comment, type HistoryEntry } from './envelope'
import {
  cleanComments,
  appendHistory,
  assertNoPlaintextCollaboration,
  mergeComments,
  mergeHistory,
  newComment,
  orphanComments,
  removeComment,
  setCommentResolved,
  sortHistory,
  visibleComments,
  withoutCollaboration,
} from './collaboration'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const at = (minute: number) => `2026-01-01T10:${String(minute).padStart(2, '0')}:00Z`
const h = (by: string | null, minute: number, summary = 'Plan aangepast'): HistoryEntry => ({ by, at: at(minute), summary })
const c = (n: number, extra: Partial<Comment> = {}): Comment => ({
  id: id(n), nodeId: id(100), by: 'An', at: at(n), text: `opmerking ${n}`, resolved: false, ...extra,
})

describe('mergeComments', () => {
  it('behoudt opmerkingen van beide kanten', () => {
    const merged = mergeComments([c(1), c(2)], [c(2), c(3)])
    expect(merged.map((x) => x.id)).toEqual([id(1), id(2), id(3)])
  })
  it('verliest geen opmerking als één kant er geen heeft', () => {
    expect(mergeComments([], [c(1)])).toEqual([c(1)])
    expect(mergeComments([c(1)], [])).toEqual([c(1)])
  })
  it('houdt een opmerking opgelost als één kant ze oploste', () => {
    expect(mergeComments([c(1)], [c(1, { resolved: true })])[0].resolved).toBe(true)
    expect(mergeComments([c(1, { resolved: true })], [c(1)])[0].resolved).toBe(true)
  })
})

describe('mergeHistory', () => {
  it('toont elke regel één keer, chronologisch', () => {
    const merged = mergeHistory([h('An', 1), h('An', 5)], [h('An', 1), h('Bo', 3)])
    expect(merged.map((e) => [e.by, e.at])).toEqual([['An', at(1)], ['Bo', at(3)], ['An', at(5)]])
  })
  it('houdt regels met hetzelfde tijdstip in de oorspronkelijke volgorde', () => {
    const merged = mergeHistory([h('An', 1, 'a'), h('An', 1, 'b')], [h('Bo', 1, 'c')])
    expect(merged.map((e) => e.summary)).toEqual(['a', 'b', 'c'])
  })
  it('begrenst op 200 en vat de OUDSTE regels samen, ook als de invoer door elkaar staat', () => {
    const ours = Array.from({ length: 150 }, (_, i) => h('An', 0, `ours ${i}`)).map((e, i) => ({ ...e, at: `2026-01-02T10:00:${String(i % 60).padStart(2, '0')}.${String(i).padStart(3, '0')}Z` }))
    const theirs = Array.from({ length: 100 }, (_, i) => ({ by: 'Bo', at: `2026-01-01T10:00:00.${String(i).padStart(3, '0')}Z`, summary: `theirs ${i}` }))
    const merged = mergeHistory(ours, theirs)
    expect(merged).toHaveLength(HISTORY_LIMIT)
    expect(merged[0]).toMatchObject({ by: null, summary: '51 oudere wijzigingen samengevat' })
    // De nieuwste regels blijven: alle 150 van ours.
    expect(merged.slice(-150).every((e) => e.summary.startsWith('ours'))).toBe(true)
  })
})

describe('sortHistory', () => {
  it('laat de invoer ongewijzigd', () => {
    const input = [h('An', 5), h('An', 1)]
    sortHistory(input)
    expect(input[0].at).toBe(at(5))
  })
})

describe('appendHistory, newComment, setCommentResolved', () => {
  it('voegt een regel toe en begrenst', () => {
    const full = Array.from({ length: HISTORY_LIMIT }, (_, i) => ({ by: 'An', at: `2026-01-01T10:00:00.${String(i).padStart(3, '0')}Z`, summary: 'x' }))
    const next = appendHistory(full, h('Bo', 59))
    expect(next).toHaveLength(HISTORY_LIMIT)
    expect(next[next.length - 1].by).toBe('Bo')
  })
  it('maakt een open opmerking met een nieuw id', () => {
    expect(newComment({ nodeId: id(9), by: null, at: at(1), text: 'hoi' }, () => id(7))).toEqual({
      id: id(7), nodeId: id(9), by: null, at: at(1), text: 'hoi', resolved: false,
    })
  })
  it('lost één opmerking op', () => {
    const next = setCommentResolved([c(1), c(2)], id(2), true)
    expect(next.map((x) => x.resolved)).toEqual([false, true])
  })
})

describe('orphanComments', () => {
  it('geeft opmerkingen zonder onderdeel', () => {
    expect(orphanComments([c(1), c(2, { nodeId: id(5) })], new Set([id(100)])).map((x) => x.id)).toEqual([id(2)])
  })
})

describe('withoutCollaboration (export zonder opmerkingen)', () => {
  it('laat opmerkingen en geschiedenis weg en de rest staan', () => {
    const env = { ...newEnvelope({ app: 'gezinsplan', schemaVersion: 2, id: id(1), createdAt: at(0), updatedAt: at(0), payload: {} }), history: [h('An', 1)], comments: [c(1)], extra: 1 }
    const out = withoutCollaboration(env)
    expect(out.history).toEqual([])
    expect(out.comments).toEqual([])
    expect(out.extra).toBe(1)
    expect(env.comments).toHaveLength(1)
    const text = writeEnvelope(out)
    expect(text).not.toContain('opmerking 1')
    expect(text).not.toContain('An')
  })
})

describe('assertNoPlaintextCollaboration (spec §8 punt 7, voorstel ADR-0012)', () => {
  const base = newEnvelope({ app: 'gezinsplan', schemaVersion: 2, id: id(1), createdAt: at(0), updatedAt: at(0), payload: {} })
  const encryption = { alg: 'AES-GCM', kdf: 'none', params: {}, iv: 'x', keyRef: 'k' }
  it('laat een onversleutelde envelop met opmerkingen door', () => {
    expect(() => assertNoPlaintextCollaboration({ ...base, history: [h('An', 1)], comments: [c(1)] })).not.toThrow()
  })
  it('laat een versleutelde envelop zonder opmerkingen, geschiedenis of lock door', () => {
    expect(() => assertNoPlaintextCollaboration({ ...base, encryption })).not.toThrow()
  })
  it.each([
    ['opmerkingen', { comments: [c(1)] }],
    ['geschiedenis', { history: [h('An', 1)] }],
    ['lock', { lock: { by: 'An', at: at(1), expiresAt: at(2) } }],
  ])('weigert %s leesbaar naast een versleutelde payload, zonder inhoud in de fout', (_, extra) => {
    let error: unknown
    try {
      assertNoPlaintextCollaboration({ ...base, encryption, ...extra })
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).name).toBe('PlaintextCollaborationError')
    expect(String((error as Error).message)).not.toMatch(/An|opmerking 1/)
  })
})

describe('#93 status per tijdstip', () => {
  it('laat de recentste statuswijziging winnen: heropend na opgelost blijft open', () => {
    const ours = c(1, { resolved: false, statusAt: at(30) })
    const theirs = c(1, { resolved: true, statusAt: at(20) })
    expect(mergeComments([ours], [theirs])[0]).toEqual(ours)
    expect(mergeComments([theirs], [ours])[0]).toEqual(ours)
  })
  it('laat opgelost winnen als dat recenter is', () => {
    const merged = mergeComments([c(1, { statusAt: at(10) })], [c(1, { resolved: true, statusAt: at(20) })])
    expect(merged[0]).toMatchObject({ resolved: true, statusAt: at(20) })
  })
  it('een tijdstip wint van geen tijdstip; zonder tijdstippen wint opgelost', () => {
    expect(mergeComments([c(1, { resolved: true })], [c(1, { statusAt: at(5) })])[0].resolved).toBe(false)
    expect(mergeComments([c(1)], [c(1, { resolved: true })])[0].resolved).toBe(true)
  })
  it('een ongeldig tijdstip telt als geen tijdstip', () => {
    expect(mergeComments([c(1, { statusAt: 'kapot' })], [c(1, { resolved: true })])[0].resolved).toBe(true)
  })
  it('setCommentResolved onthoudt het tijdstip', () => {
    expect(setCommentResolved([c(1)], id(1), true, at(7))[0]).toMatchObject({ resolved: true, statusAt: at(7) })
  })
})

describe('#93 sortHistory met ongeldig tijdstip', () => {
  it('zet ongeldige tijdstippen voorspelbaar vooraan, in hun onderlinge volgorde', () => {
    const bad1 = { by: 'x', at: 'kapot', summary: 'a' }
    const bad2 = { by: 'y', at: 'ook kapot', summary: 'b' }
    const input = [h('An', 5), bad1, h('An', 1), bad2]
    expect(sortHistory(input)).toEqual([bad1, bad2, h('An', 1), h('An', 5)])
    expect(sortHistory([...input].reverse())).toEqual([bad2, bad1, h('An', 1), h('An', 5)])
  })
})

describe('#93 removeComment met grafsteen', () => {
  it('verwijdert alleen de gekozen opmerking uit wat zichtbaar is', () => {
    expect(visibleComments(removeComment([c(1), c(2)], id(1), at(50))).map((x) => x.id)).toEqual([id(2)])
  })
  it('laat een grafsteen zonder tekst, naam of oorspronkelijk tijdstip achter', () => {
    const [tomb] = removeComment([c(1, { by: 'An Peeters', text: 'gevoelig' })], id(1), at(50))
    expect(tomb).toEqual({ id: id(1), nodeId: id(100), by: null, at: at(50), text: '', resolved: true, statusAt: at(50), deleted: true })
    expect(JSON.stringify(tomb)).not.toMatch(/gevoelig|Peeters/)
  })
  it('de grafsteen is een geldige opmerking in het bestandsformaat', () => {
    const env = { ...newEnvelope({ app: 'gezinsplan', schemaVersion: 2, id: id(1), createdAt: at(0), updatedAt: at(0), payload: {} }), comments: removeComment([c(1)], id(1), at(50)) }
    expect(() => writeEnvelope(env)).not.toThrow()
  })
  it('een verwijdering wint bij samenvoegen, aan welke kant ze ook staat', () => {
    const oud = [c(1, { text: 'gevoelig' }), c(2)]
    const nu = removeComment(oud, id(1), at(50))
    for (const merged of [mergeComments(nu, oud), mergeComments(oud, nu)]) {
      expect(visibleComments(merged).map((x) => x.id)).toEqual([id(2)])
      expect(JSON.stringify(merged)).not.toContain('gevoelig')
      expect(merged.find((x) => x.id === id(1))?.deleted).toBe(true)
    }
  })
  it('wint ook van een latere statuswijziging aan de andere kant', () => {
    const nu = removeComment([c(1)], id(1), at(10))
    const heropend = [c(1, { resolved: false, statusAt: at(59) })]
    expect(visibleComments(mergeComments(heropend, nu))).toEqual([])
  })
  it('ontdoet een grafsteen uit een ander bestand toch van tekst en naam', () => {
    const vreemd = { ...c(1, { text: 'gevoelig', by: 'Bo' }), deleted: true as const }
    const merged = mergeComments([c(1)], [vreemd])
    expect(merged[0]).toMatchObject({ text: '', by: null, deleted: true })
  })
  it('telt een grafsteen niet als weesopmerking', () => {
    expect(orphanComments(removeComment([c(1)], id(1), at(5)), new Set())).toEqual([])
  })
})

describe('grafstenen (review #93)', () => {
  it('cleanComments haalt tekst en naam uit een grafsteen', () => {
    const c = { id: '00000000-0000-4000-8000-0000000000c1', nodeId: '00000000-0000-4000-8000-0000000000c2', by: 'Naam', at: '2026-12-15T10:00:00.000Z', text: 'gevoelig', resolved: false, deleted: true } as unknown as Comment
    const [schoon] = cleanComments([c])
    expect(JSON.stringify(schoon)).not.toContain('gevoelig')
    expect(JSON.stringify(schoon)).not.toContain('Naam')
  })
  it('een grafsteen telt niet als inhoud bij versleuteling', () => {
    const tomb = cleanComments([{ id: '00000000-0000-4000-8000-0000000000c1', nodeId: '00000000-0000-4000-8000-0000000000c2', by: 'x', at: '2026-12-15T10:00:00.000Z', text: 'y', resolved: false, deleted: true } as unknown as Comment])
    expect(() => assertNoPlaintextCollaboration({ encryption: {} as never, history: [], comments: tomb, lock: null })).not.toThrow()
  })
})
