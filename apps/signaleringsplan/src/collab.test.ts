import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT } from '@binnenzak/core'
import {
  EDIT_ENTRY_MS,
  SOORTEN,
  allowedSummaries,
  cleanAuthor,
  commentsOf,
  historyOf,
  noteComment,
  noteEdit,
  nodeIdsOf,
  nodePlaces,
  summaryOf,
  withCollaboration,
} from './collab'
import type { PlanMeta } from './format/signaleringsplan'
import { t } from './i18n'
import { M, metMarkeringen, uuid } from './test/markeerplan'
import type { SignaleringsplanPayload } from './format/types'

/*
 * #178, spec §5.1: een geschiedenisregel is altijd `{ by, at, summary }` met een vaste zin, en
 * de plaatsen van onderdelen in het paneel bevatten geen inhoud.
 */

const meta = (extra: Record<string, unknown> = {}): PlanMeta => ({ envelope: { id: uuid(), history: [], comments: [], ...extra }, readOnly: false })
const at = (min: number) => new Date(Date.parse('2026-12-18T09:00:00Z') + min * 60_000)

function plan(): SignaleringsplanPayload {
  const fase = (toon: 'groen' | 'oranje' | 'rood') => ({ id: uuid(), naam: toon, toon, signalen: [], doen: [], nietDoen: [], triggers: [] })
  return metMarkeringen({ kop: { id: uuid(), voornaam: '' }, fasen: [fase('groen'), fase('oranje'), fase('rood')], contacten: [] })
}

describe('vaste zinnen (spec §5.1)', () => {
  it('heeft precies de zinnen van §5.1 en de vier opmerkingzinnen van Gezinsplan', () => {
    expect([...allowedSummaries()].sort()).toEqual(
      [
        'Plan bewerkt',
        'Fase toegevoegd',
        'Fase verwijderd',
        'Contactpersoon gewijzigd',
        'Opmerking geplaatst',
        'Opmerking opgelost',
        'Opmerking opnieuw geopend',
        'Opmerking verwijderd',
      ].sort(),
    )
    for (const key of Object.values(SOORTEN)) expect(t(key)).not.toBe(key)
  })

  it('een regel bevat alleen by, at en summary, met een toegelaten zin', () => {
    const m = noteEdit(meta(), 'An', at(0), 'faseToegevoegd')
    expect(historyOf(m)).toEqual([{ by: 'An', at: at(0).toISOString(), summary: 'Fase toegevoegd' }])
  })
})

describe('noteEdit', () => {
  it('zelfde auteur en zelfde zin binnen 30 minuten: alleen `at` schuift op', () => {
    let m = noteEdit(meta(), 'An', at(0), 'bewerkt')
    m = noteEdit(m, 'An', at(29), 'bewerkt')
    expect(historyOf(m)).toEqual([{ by: 'An', at: at(29).toISOString(), summary: 'Plan bewerkt' }])
    // Na het venster, een andere auteur of een andere zin: een nieuwe regel.
    m = noteEdit(m, 'An', at(29 + EDIT_ENTRY_MS / 60_000), 'bewerkt')
    m = noteEdit(m, 'Bo', at(70), 'bewerkt')
    m = noteEdit(m, 'Bo', at(71), 'contact')
    expect(historyOf(m).map((e) => [e.by, e.summary])).toEqual([
      ['An', 'Plan bewerkt'],
      ['An', 'Plan bewerkt'],
      ['Bo', 'Plan bewerkt'],
      ['Bo', 'Contactpersoon gewijzigd'],
    ])
  })

  it('een wissel van weergave geeft geen regel en verlengt geen bestaande regel', () => {
    const m = noteEdit(meta(), 'An', at(0), 'bewerkt')
    expect(noteEdit(m, 'An', at(5), 'weergave')).toBe(m)
    expect(historyOf(noteEdit(m, 'An', at(5), 'weergave'))[0]!.at).toBe(at(0).toISOString())
  })

  it('laat de opmerkingen en de rest van de envelop staan, en begrenst de geschiedenis', () => {
    const c = { id: uuid(), nodeId: uuid(), by: null, at: at(0).toISOString(), text: 'x', resolved: false }
    let m = meta({ comments: [c], onbekend: 'blijft' })
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) m = noteEdit(m, `A${i}`, at(i), 'bewerkt')
    expect(commentsOf(m)).toEqual([c])
    expect(m.envelope.onbekend).toBe('blijft')
    expect(historyOf(m).length).toBeLessThanOrEqual(HISTORY_LIMIT)
  })

  it('noteComment voegt altijd een eigen regel toe', () => {
    let m = noteComment(meta(), 'An', at(0), 'opmerkingGeplaatst', [])
    m = noteComment(m, 'An', at(1), 'opmerkingGeplaatst', [])
    expect(historyOf(m).map((e) => e.summary)).toEqual([summaryOf('opmerkingGeplaatst'), summaryOf('opmerkingGeplaatst')])
  })

  it('withCollaboration maakt een nieuwe meta en laat de oude ongemoeid', () => {
    const m = meta()
    const n = withCollaboration(m, [{ by: null, at: at(0).toISOString(), summary: 'Plan bewerkt' }], [])
    expect(historyOf(m)).toEqual([])
    expect(historyOf(n)).toHaveLength(1)
  })
})

describe('auteur', () => {
  it('knipt op 100 tekens, haalt besturingstekens weg en maakt van leeg null', () => {
    expect(cleanAuthor('  An  ')).toBe('An')
    expect(cleanAuthor('a'.repeat(150))).toHaveLength(100)
    expect(cleanAuthor('An\nBo')).toBe('An Bo')
    expect(cleanAuthor('   ')).toBeNull()
    expect(cleanAuthor(42)).toBeNull()
  })
})

describe('onderdelen voor opmerkingen', () => {
  it('kent de kop, elke fase, elk item en elke contactpersoon (§5.1)', () => {
    const p = plan()
    const ids = nodeIdsOf(p)
    expect(ids.has(p.kop.id)).toBe(true)
    for (const f of p.fasen) expect(ids.has(f.id)).toBe(true)
    expect(ids.has(p.fasen[0]!.signalen[0]!.id)).toBe(true)
    expect(ids.has(p.contacten[0]!.id)).toBe(true)
    expect(ids.has('iets-anders')).toBe(false)
  })

  it('een plaats is een volgnummer zonder inhoud, in de volgorde van het plan', () => {
    const p = plan()
    const places = nodePlaces(p)
    expect(places.map(([id]) => id)).toEqual([...nodeIdsOf(p)])
    expect(places[0]![1]).toBe('Plankop')
    expect(new Map(places).get(p.fasen[0]!.signalen[1]!.id)).toBe('Fase 1 · Signalen · punt 2')
    expect(new Map(places).get(p.contacten[0]!.id)).toBe('Contactpersoon 1')
    const tekst = JSON.stringify(places)
    for (const v of Object.values(M)) expect(tekst).not.toContain(v)
  })
})
