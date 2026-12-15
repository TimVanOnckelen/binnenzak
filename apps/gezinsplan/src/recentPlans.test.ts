import { describe, expect, it, vi } from 'vitest'
import type { RecentRef } from '@binnenzak/core'
import { findLastPlan } from './recentPlans'

// #104, spec startscherm §5.4: welke verwijzing "Verder met je laatste plan" mag tonen.

const ref = (n: number): RecentRef => ({
  id: `gezinsplan:indexeddb:00000000-0000-4000-8000-00000000000${n}`,
  app: 'gezinsplan',
  kind: 'indexeddb',
  key: `00000000-0000-4000-8000-00000000000${n}`,
  at: `2026-12-1${n}T10:00:00.000Z`,
})

describe('findLastPlan', () => {
  it('geeft null in de modus shared, zonder de lijst aan te raken', async () => {
    const recent = { list: vi.fn(), remove: vi.fn() }
    expect(await findLastPlan(recent, async () => ({ title: 'x' }), 'shared')).toBeNull()
    expect(recent.list).not.toHaveBeenCalled()
  })

  it('geeft de eerste verwijzing met een bestaand document, met titel en tijdstip', async () => {
    const recent = { list: async () => [ref(3), ref(2)], remove: vi.fn() }
    expect(await findLastPlan(recent, async () => ({ title: 'Mika' }), 'personal')).toEqual({ key: ref(3).key, at: ref(3).at, title: 'Mika' })
  })

  it('verwijdert een verwijzing naar een document dat er niet meer is en gaat naar de volgende', async () => {
    const remove = vi.fn(async () => {})
    const recent = { list: async () => [ref(3), ref(2)], remove }
    const peek = async (key: string) => (key === ref(3).key ? ('niet-gevonden' as const) : { title: '' })
    expect(await findLastPlan(recent, peek, 'personal')).toMatchObject({ key: ref(2).key, title: '' })
    expect(remove).toHaveBeenCalledWith(ref(3).id)
  })

  it('geeft null bij een lege lijst, een fout in de lijst of een onleesbaar document', async () => {
    expect(await findLastPlan({ list: async () => [], remove: vi.fn() }, async () => 'mislukt', 'personal')).toBeNull()
    expect(await findLastPlan({ list: async () => { throw new Error('geen IndexedDB') }, remove: vi.fn() }, async () => 'mislukt', 'personal')).toBeNull()
    expect(await findLastPlan({ list: async () => [ref(1)], remove: vi.fn() }, async () => 'mislukt', 'personal')).toBeNull()
  })
})
