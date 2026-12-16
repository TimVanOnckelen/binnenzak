// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRecentStore } from './recent'
import { findLastPlan, type PeekResult } from './recentLast'
import { expectNothingStored, watchIndexedDb } from './testkit'

// #172: verhuisd uit Gezinsplan (recentPlans.ts). De bestaande tests van de app
// (apps/gezinsplan/src/recentPlans.test.ts) blijven de regel bewaken; hier wat de verhuizing
// zelf moet bewijzen: in `shared` raakt findLastPlan de opslag niet aan.

const A = '00000000-0000-4000-8000-0000000000a1'
const B = '00000000-0000-4000-8000-0000000000b2'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('findLastPlan', () => {
  it('in shared: null, zonder de lijst te lezen of IndexedDB te openen', async () => {
    const watched = watchIndexedDb()
    const recent = createRecentStore({ app: 'gezinsplan', mode: () => 'shared' })
    const list = vi.spyOn(recent, 'list')
    const peek = vi.fn(async (): Promise<PeekResult> => ({ title: 'x' }))
    expect(await findLastPlan(recent, peek, 'shared')).toBeNull()
    expect(list).not.toHaveBeenCalled()
    expect(peek).not.toHaveBeenCalled()
    recent.close()
    await expectNothingStored(watched)
  })

  it('slaat een verdwenen document over en verwijdert de verwijzing', async () => {
    watchIndexedDb()
    const recent = createRecentStore({ app: 'gezinsplan', mode: () => 'personal' })
    await recent.add({ kind: 'indexeddb', key: A })
    await recent.add({ kind: 'indexeddb', key: B })
    const peek = async (key: string): Promise<PeekResult> => (key === B ? 'niet-gevonden' : { title: 'Fictief' })
    expect(await findLastPlan(recent, peek, 'personal')).toMatchObject({ key: A, title: 'Fictief' })
    expect((await recent.list()).map((r) => r.key)).toEqual([A])
    recent.close()
  })

  it('een verwijzing die de gebruiker zelf mag verwijderen, blijft staan en is geen "Verder"', async () => {
    watchIndexedDb()
    const recent = createRecentStore({ app: 'gezinsplan', mode: () => 'personal' })
    await recent.add({ kind: 'indexeddb', key: A })
    const peek = vi.fn(async (): Promise<PeekResult> => 'niet-gevonden')
    expect(await findLastPlan(recent, peek, 'personal', A)).toBeNull()
    expect(peek).not.toHaveBeenCalled()
    expect((await recent.list()).map((r) => r.key)).toEqual([A])
    recent.close()
  })

  it('mislukt het lezen van een document, dan geen "Verder"', async () => {
    watchIndexedDb()
    const recent = createRecentStore({ app: 'gezinsplan', mode: () => 'personal' })
    await recent.add({ kind: 'indexeddb', key: A })
    expect(await findLastPlan(recent, async () => 'mislukt', 'personal')).toBeNull()
    recent.close()
  })
})
