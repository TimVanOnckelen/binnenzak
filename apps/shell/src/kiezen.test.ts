import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it, vi } from 'vitest'
import { createSettingsStore } from '@binnenzak/core'
import { APP_DATABASES, heeftAppData, moetKiezen, neemGratisAanBijAppData, type KeuzeInvoer } from './kiezen'

// #107 deel 1, shell.md §3.1 en B-48.
const basis: KeuzeInvoer = { gebruik: null, heeftAccount: false, verwerktRedirect: false, heeftAppData: false }

describe('moetKiezen', () => {
  it('eerste start: geen keuze, geen account, geen redirect, geen app-data → kiesscherm', () => {
    expect(moetKiezen(basis)).toBe(true)
  })

  it.each(['gratis', 'organisatie'] as const)('een geldige keuze (%s) → geen kiesscherm', (gebruik) => {
    expect(moetKiezen({ ...basis, gebruik })).toBe(false)
  })

  it.each([['Sam Peeters'], [''], ['GRATIS'], [' gratis'], [1], [{}], [undefined]])(
    'een ongeldige waarde (%j) telt als niet gezet → kiesscherm',
    (gebruik) => {
      expect(moetKiezen({ ...basis, gebruik: gebruik as never })).toBe(true)
    },
  )

  it('een aangemelde account → geen kiesscherm', () => {
    expect(moetKiezen({ ...basis, heeftAccount: true })).toBe(false)
  })

  it('terugkeer van een aanmelding → geen kiesscherm', () => {
    expect(moetKiezen({ ...basis, verwerktRedirect: true })).toBe(false)
  })

  it('B-48: er staan al app-databases op het toestel → geen kiesscherm', () => {
    expect(moetKiezen({ ...basis, heeftAppData: true })).toBe(false)
  })

  it('alle 16 combinaties: alleen kiezen als alles "nee" is', () => {
    for (let i = 0; i < 16; i++) {
      const invoer: KeuzeInvoer = {
        gebruik: i & 1 ? 'gratis' : null,
        heeftAccount: !!(i & 2),
        verwerktRedirect: !!(i & 4),
        heeftAppData: !!(i & 8),
      }
      expect(moetKiezen(invoer)).toBe(i === 0)
    }
  })

  it('fail-safe: alleen exact true telt voor de vlaggen', () => {
    expect(moetKiezen({ ...basis, heeftAccount: 'ja' as never })).toBe(true)
    expect(moetKiezen({ ...basis, heeftAppData: 1 as never })).toBe(true)
  })
})

describe('heeftAppData', () => {
  const open = (factory: IDBFactory, name: string) =>
    new Promise<void>((resolve, reject) => {
      const req = factory.open(name, 1)
      req.onsuccess = () => {
        req.result.close()
        resolve()
      }
      req.onerror = () => reject(req.error)
    })

  it('de lijst bevat de databases van de apps, niet de gedeelde recente lijst', () => {
    expect(APP_DATABASES).toContain('binnenzak-gezinsplan')
    expect(APP_DATABASES).toContain('binnenzak-gezinsplan-sleutels')
    expect(APP_DATABASES).not.toContain('binnenzak-recent')
    // #186: ook de databases van het Signaleringsplan.
    expect(APP_DATABASES).toContain('binnenzak-signaleringsplan')
    expect(APP_DATABASES).toContain('binnenzak-signaleringsplan-sleutels')
  })

  it('leeg toestel → false', async () => {
    expect(await heeftAppData(new IDBFactory())).toBe(false)
  })

  it('alleen binnenzak-recent → false (de recente lijst is geen plan)', async () => {
    const f = new IDBFactory()
    await open(f, 'binnenzak-recent')
    expect(await heeftAppData(f)).toBe(false)
  })

  it('binnenzak-gezinsplan bestaat → true', async () => {
    const f = new IDBFactory()
    await open(f, 'binnenzak-gezinsplan')
    expect(await heeftAppData(f)).toBe(true)
  })

  // #186, B-48: wie alleen een Signaleringsplan op het toestel heeft, ziet het kiesscherm niet meer.
  it('alleen binnenzak-signaleringsplan bestaat → true', async () => {
    const f = new IDBFactory()
    await open(f, 'binnenzak-signaleringsplan')
    expect(await heeftAppData(f)).toBe(true)
  })

  it('een vreemde database → false', async () => {
    const f = new IDBFactory()
    await open(f, 'iets-anders')
    expect(await heeftAppData(f)).toBe(false)
  })

  it('opent nooit een database (geen lege database aanmaken)', async () => {
    const f = new IDBFactory()
    const spy = vi.spyOn(f, 'open')
    await heeftAppData(f)
    expect(spy).not.toHaveBeenCalled()
    expect(await f.databases()).toEqual([])
  })

  it('zonder IndexedDB, zonder databases() (Firefox < 126) of als databases() faalt → false, zonder te gooien', async () => {
    expect(await heeftAppData(undefined)).toBe(false)
    expect(await heeftAppData({} as IDBFactory)).toBe(false)
    expect(await heeftAppData({ databases: () => Promise.reject(new Error('x')) } as unknown as IDBFactory)).toBe(false)
    expect(await heeftAppData({ databases: () => Promise.resolve('onzin') } as unknown as IDBFactory)).toBe(false)
  })
})

describe('neemGratisAanBijAppData (B-48)', () => {
  const store = (mode: 'personal' | 'shared') => {
    const map = new Map<string, string>()
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: vi.fn((k: string, v: string) => void map.set(k, v)) }
    return { settings: createSettingsStore({ mode: () => mode, storage: () => storage }), storage, map }
  }

  it('personal, app-data, geen keuze → gratis, en bewaard', () => {
    const { settings, map } = store('personal')
    neemGratisAanBijAppData(settings, true)
    expect(settings.get('gebruik')).toBe('gratis')
    expect(map.get('binnenzak_gebruik')).toBe('gratis')
  })

  it('zonder app-data verandert er niets', () => {
    const { settings, storage } = store('personal')
    neemGratisAanBijAppData(settings, false)
    expect(settings.get('gebruik')).toBeNull()
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('een bestaande keuze blijft staan', () => {
    const { settings, map } = store('personal')
    settings.set('gebruik', 'organisatie')
    neemGratisAanBijAppData(settings, true)
    expect(settings.get('gebruik')).toBe('organisatie')
    expect(map.get('binnenzak_gebruik')).toBe('organisatie')
  })

  it('shared: alleen in het geheugen', () => {
    const { settings, storage } = store('shared')
    neemGratisAanBijAppData(settings, true)
    expect(settings.get('gebruik')).toBe('gratis')
    expect(storage.setItem).not.toHaveBeenCalled()
  })
})
