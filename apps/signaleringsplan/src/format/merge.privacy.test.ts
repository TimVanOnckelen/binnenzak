import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { MergeError, mergePlan, resolveMerge, type MergeInput } from './merge'
import type { SignaleringsplanPayload } from './types'
import { ROOD_SOORTEN, ROOD_VARIANTEN, basisPlan, c, lijst, roodScenario, voorbeelden, wijzig } from './merge.testkit'

/*
 * Samenvoegen doet geen netwerkverkeer en zet geen inhoud in logs of foutmeldingen (#176, AC 4;
 * spec signaleringsplan.md §5.1, §10 punt 9, §11.3 punt 6; ADR-0001, B-16).
 */

/** Een telefoonnummer mag geen letters bevatten (§3.3); dit nummer dient zelf als markering. */
const MARKEER_TEL = '+32 000 98 76 54'
const MARKEER = /MARKEER[A-Z0-9-]*/
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/** Markeerteksten in voornaam, een item, rol, naam en telefoon; aan beide kanten verschillend, zodat ze ook in conflicten zitten. */
function gemarkeerd(input: MergeInput): MergeInput {
  const merk = (p: SignaleringsplanPayload | null, kant: string): SignaleringsplanPayload | null =>
    p === null
      ? null
      : wijzig(p, (q) => {
          q.kop.voornaam = `MARKEER-VOORNAAM-${kant}`
          lijst(q, q.fasen[0].id, 'signalen').push({ id: c(0x99), html: `<p><strong>MARKEER-ITEM-${kant}</strong></p>` })
          q.contacten.push({ id: c(0x98), rol: `MARKEER-ROL-${kant}`, naam: `MARKEER-NAAM-${kant}`, telefoon: kant === 'MIJN' ? MARKEER_TEL : '+32 000 11 22 33', faseIds: [] })
        })
  return {
    ...input,
    basis: merk(input.basis, 'BASIS'),
    mijn: merk(input.mijn, 'MIJN') as SignaleringsplanPayload,
    ander: merk(input.ander, 'ANDER') as SignaleringsplanPayload,
  }
}

const scenarios = (): [string, MergeInput][] => [
  ...voorbeelden().map((v): [string, MergeInput] => [`voorbeeld ${v.nr}`, gemarkeerd(v.input)]),
  ...ROOD_SOORTEN.flatMap((s) => ROOD_VARIANTEN.map((v): [string, MergeInput] => [`rood ${s}/${v}`, gemarkeerd(roodScenario(s, v))])),
]

let spionnen: MockInstance[] = []
let netwerk: ReturnType<typeof vi.fn>[] = []

beforeEach(() => {
  const consoleMethodes = Object.keys(console).filter((k) => typeof (console as unknown as Record<string, unknown>)[k] === 'function') as (keyof Console)[]
  spionnen = consoleMethodes.map((m) => vi.spyOn(console, m as 'log').mockImplementation(() => {}))
  const fetch = vi.fn()
  const xhr = vi.fn()
  const image = vi.fn()
  const beacon = vi.fn()
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('XMLHttpRequest', xhr)
  vi.stubGlobal('Image', image)
  vi.stubGlobal('WebSocket', vi.fn())
  vi.stubGlobal('EventSource', vi.fn())
  if ('sendBeacon' in navigator) spionnen.push(vi.spyOn(navigator, 'sendBeacon').mockImplementation(() => true))
  else Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
  netwerk = [fetch, xhr, image, beacon]
})

afterEach(() => {
  for (const s of spionnen) expect(s).not.toHaveBeenCalled()
  for (const n of netwerk) expect(n).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const foutVan = (f: () => unknown): unknown => {
  try {
    f()
  } catch (e) {
    return e
  }
  throw new Error('testfout: er kwam geen fout')
}

/** De boodschap, de naam, String() en de JSON-vorm van een fout bevatten geen inhoud en geen id. */
function zonderInhoud(e: unknown) {
  expect(e).toBeInstanceOf(MergeError)
  const err = e as MergeError
  for (const t of [err.message, err.name, String(err), JSON.stringify(err), err.code]) {
    expect(t).not.toMatch(MARKEER)
    expect(t).not.toMatch(UUID)
    expect(t).not.toContain(MARKEER_TEL)
  }
  expect(Object.keys(err).sort()).toEqual(['code', 'name'])
}

describe('geen netwerk, geen log', () => {
  it.each(scenarios())('%s: samenvoegen en afronden', (_n, input) => {
    const r = mergePlan(input)
    // Het voorstel en de conflicten mogen inhoud bevatten (het scherm van #23 toont ze); ze blijven in het geheugen.
    const keuzes = new Map(r.conflicten.map((k) => [k.id, k.soort === 'bestaan' || k.soort === 'geenBasis' ? ('behouden' as const) : ('ander' as const)]))
    resolveMerge(r, keuzes)
    // Het overzicht van automatisch overgenomen wijzigingen bevat geen inhoud: alleen id's en veldnamen.
    expect(JSON.stringify(r.automatisch)).not.toMatch(MARKEER)
    expect(JSON.stringify(r.automatisch)).not.toContain(MARKEER_TEL)
  })

  it.each(scenarios().filter(([n]) => n.startsWith('rood') || ['voorbeeld 2', 'voorbeeld 3', 'voorbeeld 8'].includes(n)))('%s: open conflict geeft een fout zonder inhoud', (_n, input) => {
    zonderInhoud(foutVan(() => resolveMerge(mergePlan(input), new Map())))
  })

  it('een ongeldige keuze geeft een fout zonder inhoud', () => {
    const r = mergePlan(gemarkeerd(roodScenario('naam', 'rood')))
    zonderInhoud(foutVan(() => resolveMerge(r, new Map(r.conflicten.map((k) => [k.id, 'behouden'])))))
  })

  it('ongeldige invoer geeft een fout zonder inhoud', () => {
    const geldig = gemarkeerd(voorbeelden()[0].input)
    const telefoonMetLetters = wijzig(geldig.mijn, (p) => (p.contacten[0].telefoon = 'MARKEER-TEL'))
    const teLang = wijzig(geldig.ander, (p) => (p.kop.voornaam = `MARKEER-${'x'.repeat(80)}`))
    const dubbeleId = wijzig(geldig.mijn, (p) => (p.fasen[1].id = p.fasen[0].id))
    for (const input of [
      { ...geldig, mijn: telefoonMetLetters },
      { ...geldig, ander: teLang },
      { ...geldig, basis: dubbeleId },
      { ...geldig, mijn: null as unknown as SignaleringsplanPayload },
      null as unknown as MergeInput,
    ])
      zonderInhoud(foutVan(() => mergePlan(input)))
  })

  it('een absurd diep genest onbekend veld geeft `ongeldig`, geen RangeError met waarden', () => {
    let diep: unknown = 'MARKEER-DIEP'
    for (let n = 0; n < 200_000; n++) diep = [diep]
    const mijn = { ...basisPlan(), extra: diep } as SignaleringsplanPayload
    zonderInhoud(foutVan(() => mergePlan({ basis: basisPlan(), mijn, ander: basisPlan(), mijnUpdatedAt: '', anderUpdatedAt: '' })))
  })

  it('geen fasen meer (keuzes laten niets over): een fout zonder inhoud', () => {
    const b = wijzig(basisPlan(), (p) => (p.fasen = [p.fasen[0], p.fasen[1]]))
    // Mijn verwijdert de eerste fase en hernoemt de tweede (F3); de ander verwijdert de tweede (F2 voor de eerste).
    const mijn = wijzig(b, (p) => ((p.fasen = [p.fasen[1]]), (p.fasen[0].naam = 'MARKEER-FASE')))
    const ander = wijzig(b, (p) => (p.fasen = [p.fasen[0]]))
    const merk = (p: SignaleringsplanPayload) => wijzig(p, (q) => (q.kop.voornaam = 'MARKEER-VOORNAAM'))
    const r = mergePlan({ basis: merk(b), mijn: merk(mijn), ander: merk(ander), mijnUpdatedAt: '', anderUpdatedAt: '' })
    const e = foutVan(() => resolveMerge(r, new Map(r.conflicten.map((k) => [k.id, 'weglaten' as const]))))
    expect((e as MergeError).code).toBe('geen-fasen')
    zonderInhoud(e)
  })

  it('welke fase blijft (B-68): open conflict geeft een fout zonder inhoud', () => {
    const b = wijzig(basisPlan(), (p) => {
      p.kop.voornaam = 'MARKEER-VOORNAAM'
      p.fasen = [p.fasen[0], p.fasen[1]]
      for (const f of p.fasen) f.naam = 'MARKEER-FASE'
    })
    const r = mergePlan({ basis: b, mijn: wijzig(b, (p) => (p.fasen = [p.fasen[1]])), ander: wijzig(b, (p) => (p.fasen = [p.fasen[0]])), mijnUpdatedAt: '', anderUpdatedAt: '' })
    expect(r.conflicten.map((k) => k.soort)).toEqual(['laatsteFase'])
    zonderInhoud(foutVan(() => resolveMerge(r, new Map())))
    expect(JSON.stringify(r.automatisch)).not.toMatch(MARKEER)
  })

  it('boven de schemalimiet: een fout zonder inhoud', () => {
    const b = basisPlan()
    const zeven = (start: number) => (p: SignaleringsplanPayload) => {
      p.kop.voornaam = 'MARKEER-VOORNAAM'
      p.fasen = Array.from({ length: 7 }, (_, k) => ({ ...p.fasen[0], id: `00000000-0000-4000-8000-${(0x900 + start + k).toString(16).padStart(12, '0')}`, naam: 'MARKEER-FASE' }))
    }
    const e = foutVan(() => resolveMerge(mergePlan({ basis: b, mijn: wijzig(b, zeven(0)), ander: wijzig(b, zeven(10)), mijnUpdatedAt: '', anderUpdatedAt: '' }), new Map()))
    expect((e as MergeError).code).toBe('boven-limiet')
    zonderInhoud(e)
  })
})

/*
 * Statische controle op de broncode: de samenvoegmodules roepen geen netwerk-API, geen console en
 * geen opslag aan. Vult de gespiede API's hierboven aan (een pad dat de tests niet raken).
 */
const bronnen = import.meta.glob<string>(['./merge.ts', '../../../../packages/core/src/merge3.ts'], { query: '?raw', import: 'default', eager: true })

describe('broncode van het samenvoegen', () => {
  it('bevat geen netwerk, console of opslag', () => {
    expect(Object.keys(bronnen)).toHaveLength(2)
    for (const tekst of Object.values(bronnen)) {
      const code = tekst.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      for (const verboden of [/\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /\bconsole\b/, /localStorage|sessionStorage|indexedDB/, /new\s+Image\b/, /\bimport\s*\(/])
        expect(code).not.toMatch(verboden)
    }
  })
})
