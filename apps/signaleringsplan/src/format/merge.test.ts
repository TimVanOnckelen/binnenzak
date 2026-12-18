import { describe, expect, it } from 'vitest'
import { MergeError, mergePlan, mergePlanMeta, planNodeIds, resolveMerge, type Keuze, type MergeInput, type MergeResult, type PlanConflict } from './merge'
import { hasUniqueIds, isValidPayloadV1 } from './validate'
import { LIJSTEN, type SignaleringsplanPayload } from './types'
import {
  G,
  KOP,
  O,
  P,
  Q,
  R,
  ROOD_SOORTEN,
  ROOD_VARIANTEN,
  T10,
  T11,
  basisPlan,
  c,
  fase,
  htmls,
  i,
  id,
  ids,
  lijst,
  nieuweFase,
  roodScenario,
  verplaats,
  voorbeelden,
  wijzig,
  zetHtml,
  zonderFase,
} from './merge.testkit'

/*
 * Samenvoegregels van Signaleringsplan (#176), spec signaleringsplan.md §4.2 tot §4.4 en het
 * testplan van §11.3. "Mijn" is A, "ander" is B.
 */

const merge = (basis: SignaleringsplanPayload | null, mijn: SignaleringsplanPayload, ander: SignaleringsplanPayload, mijnUpdatedAt = T10, anderUpdatedAt = T11) =>
  mergePlan({ basis, mijn, ander, mijnUpdatedAt, anderUpdatedAt })

const omgekeerd = (x: MergeInput): MergeInput => ({ basis: x.basis, mijn: x.ander, ander: x.mijn, mijnUpdatedAt: x.anderUpdatedAt, anderUpdatedAt: x.mijnUpdatedAt })

const kort = (cs: readonly PlanConflict[]) => cs.map((k) => ({ soort: k.soort, onderdeel: k.onderdeel, onderdeelId: k.onderdeelId, voorselectie: k.voorselectie }))

const fout = (fn: () => unknown): string | undefined => {
  try {
    fn()
  } catch (e) {
    return e instanceof MergeError ? e.code : `geen MergeError: ${String(e)}`
  }
  return undefined
}

/** Alle keuzes in één richting, bv. alles `mijn` of `behouden`. */
const kies = (r: MergeResult, bestaan: Keuze, rest: Keuze) =>
  new Map(r.conflicten.map((k) => [k.id, k.soort === 'bestaan' || k.soort === 'geenBasis' ? bestaan : rest] as const))

/**
 * De inhoud van een plan voor de commutativiteit: sleutels gesorteerd (de volgorde van onbekende
 * sleutels is geen inhoud) en een ontbrekende `view` als `bord` (spec §3.3).
 */
function inhoud(p: SignaleringsplanPayload): string {
  const sorteer = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sorteer) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorteer((v as Record<string, unknown>)[k])])) : v
  return JSON.stringify(sorteer({ ...p, view: p.view ?? 'bord' }))
}

describe('de dertien voorbeelden van §4.4', () => {
  const verwacht: Record<number, (p: SignaleringsplanPayload) => void> = {
    1: (p) => expect(htmls(p, R, 'doen')).toEqual(['<p>Geef ruimte, blijf in de buurt</p>', '<p>Bel de coördinator</p>']),
    4: (p) => expect(p.contacten).toEqual([{ id: c(1), rol: 'Moeder', naam: '', telefoon: '+32 000 22 22 22', wanneer: '', faseIds: [] }]),
    6: (p) => {
      expect(ids(p.fasen)).toEqual([G, R, P, O])
      expect(p.contacten[0].faseIds).toEqual([R, P])
    },
    7: (p) => expect(fase(p, G).naam).toBe('Goed'),
    12: (p) => {
      expect(p.view).toBe('leesversie')
      expect(htmls(p, G, 'doen')).toEqual(['<p>Wandelen in het park</p>'])
    },
    13: (p) => expect(p.view).toBe('bord'),
  }

  it.each(voorbeelden().map((v) => [v.nr, v] as const))('voorbeeld %i', (nr, v) => {
    const r = mergePlan(v.input)
    expect(kort(r.conflicten)).toEqual(v.conflicten)
    for (const k of r.conflicten) expect(k.bulk).toBe(k.onderdeel === 'kop')
    if (v.conflicten.length === 0) {
      verwacht[nr]?.(r.voorstel)
      // Zonder conflict is het voorstel ook het resultaat.
      expect(resolveMerge(r, new Map())).toEqual(r.voorstel)
    }
  })

  it('voorbeeld 2 en 10: samenvoegen wacht op een keuze', () => {
    for (const nr of [2, 3, 5, 8, 10, 11]) {
      const v = voorbeelden().find((x) => x.nr === nr)!
      expect(fout(() => resolveMerge(mergePlan(v.input), new Map()))).toBe('open-conflict')
    }
  })

  it('voorbeeld 9: een conflict in de kop gebruikt zonder keuze de voorselectie "mijn"', () => {
    const r = mergePlan(voorbeelden().find((x) => x.nr === 9)!.input)
    expect(resolveMerge(r, new Map()).kop.evaluatieOp).toBe('2027-05-01')
    expect(resolveMerge(r, new Map([[r.conflicten[0].id, 'ander']])).kop.evaluatieOp).toBe('2027-07-01')
  })

  it('voorbeeld 10 en 11: het conflict bevat beide gesaneerde versies en zegt of alleen de opmaak verschilt', () => {
    const [tien] = mergePlan(voorbeelden().find((x) => x.nr === 10)!.input).conflicten
    expect(tien).toMatchObject({ mijn: '<p><strong>Niet</strong> aanraken</p>', ander: '<p>Niet aanraken, ook niet op de schouder</p>', alleenOpmaak: false, veld: 'html' })
    const [elf] = mergePlan(voorbeelden().find((x) => x.nr === 11)!.input).conflicten
    expect(elf).toMatchObject({ mijn: '<p><strong>Niet</strong> aanraken</p>', ander: '<p><em>Niet</em> aanraken</p>', alleenOpmaak: true })
  })

  it('voorbeeld 3 en 5: kiezen voor behouden of verwijderen', () => {
    const drie = mergePlan(voorbeelden().find((x) => x.nr === 3)!.input)
    expect(htmls(resolveMerge(drie, kies(drie, 'behouden', 'mijn')), O, 'signalen')).toEqual(['<p>Wordt stil en trekt zich terug</p>'])
    expect(htmls(resolveMerge(drie, kies(drie, 'weglaten', 'mijn')), O, 'signalen')).toEqual([])
    const vijf = mergePlan(voorbeelden().find((x) => x.nr === 5)!.input)
    const behouden = resolveMerge(vijf, kies(vijf, 'behouden', 'mijn'))
    expect(ids(behouden.fasen)).toEqual([G, O, R])
    expect(fase(behouden, R).naam).toBe('Crisis')
    expect(ids(resolveMerge(vijf, kies(vijf, 'weglaten', 'mijn')).fasen)).toEqual([G, O])
  })

  it('voorbeeld 8: zonder basis behouden of weglaten', () => {
    const acht = mergePlan(voorbeelden().find((x) => x.nr === 8)!.input)
    expect(ids(lijst(resolveMerge(acht, kies(acht, 'behouden', 'mijn')), R, 'doen'))).toEqual([i(5)])
    expect(lijst(resolveMerge(acht, kies(acht, 'weglaten', 'mijn')), R, 'doen')).toEqual([])
  })
})

describe('algemene regels A1 tot A5', () => {
  it('A1: alleen één kant wijzigde, die kant wint, en het staat in het overzicht', () => {
    const r = merge(basisPlan(), wijzig(basisPlan(), (p) => (p.kop.opgesteldDoor = 'Team Zon')), wijzig(basisPlan(), (p) => (fase(p, O).omschrijving = 'Onrustig')))
    expect(r.conflicten).toEqual([])
    expect(r.voorstel.kop.opgesteldDoor).toBe('Team Zon')
    expect(fase(r.voorstel, O).omschrijving).toBe('Onrustig')
    expect(r.automatisch).toEqual(
      expect.arrayContaining([
        { soort: 'veld', onderdeel: 'kop', onderdeelId: KOP, faseId: null, veld: 'opgesteldDoor', kant: 'mijn' },
        { soort: 'veld', onderdeel: 'fase', onderdeelId: O, faseId: O, veld: 'omschrijving', kant: 'ander' },
      ]),
    )
  })

  it('A1: "geen waarde" is ook een waarde (foto weg, datum leeg)', () => {
    const b = wijzig(basisPlan(), (p) => (p.kop.foto = 'data:image/png;base64,AAAA'))
    const r = merge(b, wijzig(b, (p) => (p.kop.foto = null)), wijzig(b, (p) => (p.kop.opgesteldOp = null)))
    expect(r.voorstel.kop.foto).toBeNull()
    expect(r.voorstel.kop.opgesteldOp).toBeNull()
  })

  it('A2: dezelfde wijziging aan beide kanten is geen conflict', () => {
    const r = merge(basisPlan(), wijzig(basisPlan(), (p) => (fase(p, R).toon = 'paars')), wijzig(basisPlan(), (p) => (fase(p, R).toon = 'paars')))
    expect(r.conflicten).toEqual([])
    expect(fase(r.voorstel, R).toon).toBe('paars')
  })

  it('A3: beide verschillend geeft een conflict per veld, ook voor de toon en de omschrijving', () => {
    const r = merge(
      basisPlan(),
      wijzig(basisPlan(), (p) => ((fase(p, O).toon = 'blauw'), (fase(p, O).omschrijving = 'X'))),
      wijzig(basisPlan(), (p) => ((fase(p, O).toon = 'grijs'), (fase(p, O).omschrijving = 'Y'))),
    )
    expect(r.conflicten.map((k) => [k.soort, k.onderdeel, k.onderdeelId, k.veld, k.voorselectie])).toEqual([
      ['scalair', 'fase', O, 'toon', null],
      ['scalair', 'fase', O, 'omschrijving', null],
    ])
    expect(fout(() => resolveMerge(r, new Map([[r.conflicten[0].id, 'mijn']])))).toBe('open-conflict')
    const klaar = resolveMerge(r, new Map([[r.conflicten[0].id, 'mijn'], [r.conflicten[1].id, 'ander']]))
    expect(fase(klaar, O)).toMatchObject({ toon: 'blauw', omschrijving: 'Y' })
  })

  it('A3 op een contactpersoon: geen voorselectie, geen bulk', () => {
    const b = wijzig(basisPlan(), (p) => p.contacten.push({ id: c(1), rol: 'Mama', faseIds: [] }))
    const r = merge(b, wijzig(b, (p) => (p.contacten[0].rol = 'Moeder')), wijzig(b, (p) => (p.contacten[0].rol = 'Mams')))
    expect(r.conflicten).toEqual([expect.objectContaining({ soort: 'scalair', onderdeel: 'contact', onderdeelId: c(1), veld: 'rol', voorselectie: null, bulk: false })])
  })

  it('A4: zonder basis is elk verschil een conflict, ook "alleen aan één kant"', () => {
    const mijn = wijzig(basisPlan(), (p) => {
      p.contacten.push({ id: c(1), rol: 'Mama', faseIds: [R] })
      fase(p, G).naam = 'Goed'
      p.kop.voornaam = 'Rob'
    })
    const ander = wijzig(basisPlan(), (p) => {
      p.contacten.push({ id: c(2), rol: 'Papa', faseIds: [] })
      fase(p, G).naam = 'Groen'
    })
    const r = merge(null, mijn, ander)
    expect(kort(r.conflicten)).toEqual([
      { soort: 'scalair', onderdeel: 'kop', onderdeelId: KOP, voorselectie: 'mijn' },
      { soort: 'scalair', onderdeel: 'fase', onderdeelId: G, voorselectie: null },
      { soort: 'geenBasis', onderdeel: 'contact', onderdeelId: c(1), voorselectie: null },
      { soort: 'geenBasis', onderdeel: 'contact', onderdeelId: c(2), voorselectie: null },
    ])
  })

  it('A4: zonder basis en zonder verschil geen enkel conflict', () => {
    expect(merge(null, basisPlan(), basisPlan()).conflicten).toEqual([])
  })

  it('een ontbrekend optioneel veld en zijn standaardwaarde (§3.3) zijn dezelfde waarde: geen schijnconflict', () => {
    const b = wijzig(basisPlan(), (p) => {
      delete (fase(p, G) as { omschrijving?: string }).omschrijving
      delete (p.kop as { foto?: unknown }).foto
      p.contacten.push({ id: c(1), rol: 'Wacht', faseIds: [] })
    })
    // Mijn schrijft de standaardwaarden uit (een andere versie van de app), de ander wijzigt echt.
    const mijn = wijzig(b, (p) => {
      fase(p, G).omschrijving = ''
      p.kop.foto = null
      Object.assign(p.contacten[0], { naam: '', telefoon: '', wanneer: '' })
    })
    const ander = wijzig(b, (p) => {
      fase(p, G).omschrijving = 'Rustig'
      p.contacten[0].telefoon = '+32 000 11 11 11'
    })
    const r = merge(b, mijn, ander)
    expect(r.conflicten).toEqual([])
    expect(fase(r.voorstel, G).omschrijving).toBe('Rustig')
    expect(r.voorstel.contacten[0].telefoon).toBe('+32 000 11 11 11')
    // Alleen de echte wijzigingen staan in het overzicht, niet het uitschrijven van de standaard.
    const velden = r.automatisch.filter((a) => a.soort === 'veld').map((a) => [a.kant, a.veld])
    expect(velden).toEqual([
      ['ander', 'omschrijving'],
      ['ander', 'telefoon'],
    ])
  })

  it('A5: tekst aan de ene kant en verplaatsing aan de andere is geen conflict', () => {
    const b = wijzig(basisPlan(), (p) => lijst(p, G, 'doen').push({ id: i(1), html: '<p>a</p>' }))
    const r = merge(b, wijzig(b, (p) => zetHtml(p, i(1), '<p>b</p>')), wijzig(b, (p) => verplaats(p, i(1), O, 'signalen')))
    expect(r.conflicten).toEqual([])
    expect(lijst(r.voorstel, G, 'doen')).toEqual([])
    expect(lijst(r.voorstel, O, 'signalen')).toEqual([{ id: i(1), html: '<p>b</p>' }])
  })
})

describe('fasen: F1 tot F3 (ook de PO-beslissing van 16/12)', () => {
  it('F1: een nieuwe fase aan één kant komt erbij', () => {
    const r = merge(basisPlan(), wijzig(basisPlan(), (p) => p.fasen.push(nieuweFase(P, 'Herstel', 'paars'))), basisPlan())
    expect(ids(r.voorstel.fasen)).toEqual([G, O, R, P])
    expect(r.automatisch).toContainEqual({ soort: 'toegevoegd', onderdeel: 'fase', onderdeelId: P, faseId: P, veld: null, kant: 'mijn' })
  })

  it('F1: een fase dubbel toegevoegd (andere id, dezelfde toon): beide erbij, geen conflict, geldig', () => {
    const r = merge(basisPlan(), wijzig(basisPlan(), (p) => p.fasen.push(nieuweFase(P, 'Paars', 'paars'))), wijzig(basisPlan(), (p) => p.fasen.push(nieuweFase(Q, 'Paars', 'paars'))))
    expect(r.conflicten).toEqual([])
    expect(ids(r.voorstel.fasen)).toEqual([G, O, R, P, Q])
    expect(isValidPayloadV1(resolveMerge(r, new Map()))).toBe(true)
  })

  it('F1: 6 + 6 nieuwe fasen geven 12, en 20 + 20 items in één lijst 40: geldig (editorlimiet, §11.3 punt 5)', () => {
    const b = basisPlan()
    const zes = (start: number) => (p: SignaleringsplanPayload) => {
      p.fasen = Array.from({ length: 6 }, (_, k) => nieuweFase(id(0x500 + start + k), `F${k}`, 'groen'))
      const doel = p.fasen[0].doen
      for (let k = 0; k < 20; k++) doel.push({ id: id(0x600 + start * 100 + k), html: `<p>${'x'.repeat(290)}</p>` })
    }
    // Elke kant verving de drie fasen van de basis door zes eigen fasen (F2 voor G, O en R).
    const mijn = wijzig(b, zes(0))
    const ander = wijzig(b, zes(10))
    const r = merge(b, mijn, ander)
    expect(r.conflicten).toEqual([])
    const klaar = resolveMerge(r, new Map())
    expect(klaar.fasen).toHaveLength(12)
    expect(isValidPayloadV1(klaar) && hasUniqueIds(klaar)).toBe(true)

    // 20 + 20 items in dezelfde lijst van een gedeelde fase.
    const b2 = basisPlan()
    const twintig = (start: number) => (p: SignaleringsplanPayload) => {
      for (let k = 0; k < 20; k++) lijst(p, R, 'doen').push({ id: id(0x700 + start + k), html: '<p>item</p>' })
    }
    const r2 = merge(b2, wijzig(b2, twintig(0)), wijzig(b2, twintig(100)))
    const klaar2 = resolveMerge(r2, new Map())
    expect(lijst(klaar2, R, 'doen')).toHaveLength(40)
    expect(isValidPayloadV1(klaar2)).toBe(true)
  })

  it('F2: verwijderd aan één kant, aan de andere kant ongewijzigd: verwijderd', () => {
    const b = wijzig(basisPlan(), (p) => lijst(p, O, 'doen').push({ id: i(1), html: '<p>a</p>' }))
    const r = merge(b, b, wijzig(b, (p) => zonderFase(p, O)))
    expect(r.conflicten).toEqual([])
    expect(ids(r.voorstel.fasen)).toEqual([G, R])
    expect(r.automatisch).toContainEqual({ soort: 'verwijderd', onderdeel: 'fase', onderdeelId: O, faseId: O, veld: null, kant: 'ander' })
    // Het item gaat mee weg, zonder eigen conflict.
    expect(JSON.stringify(r.voorstel)).not.toContain(i(1))
  })

  it('F2: aan beide kanten verwijderd: weg', () => {
    const r = merge(basisPlan(), wijzig(basisPlan(), (p) => zonderFase(p, O)), wijzig(basisPlan(), (p) => zonderFase(p, O)))
    expect(r.conflicten).toEqual([])
    expect(ids(r.voorstel.fasen)).toEqual([G, R])
  })

  it('F3: hernoemd tegenover verwijderd (A1 + F3 van de PO-beslissing)', () => {
    const r = merge(basisPlan(), wijzig(basisPlan(), (p) => zonderFase(p, R)), wijzig(basisPlan(), (p) => (fase(p, R).naam = 'Crisis')))
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'fase', onderdeelId: R, voorselectie: null }])
    expect(r.conflicten[0].mijn).toBeNull()
    expect(r.conflicten[0].ander).toMatchObject({ id: R, naam: 'Crisis' })
  })

  it('F3: een item toegevoegd aan een fase die de andere kant verwijderde: één conflict op de fase, geen tweede op het item', () => {
    const r = merge(basisPlan(), wijzig(basisPlan(), (p) => lijst(p, R, 'doen').push({ id: i(1), html: '<p>nieuw</p>' })), wijzig(basisPlan(), (p) => zonderFase(p, R)))
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'fase', onderdeelId: R, voorselectie: null }])
    // "Fase behouden met de wijzigingen" brengt ook het nieuwe item mee.
    const behouden = resolveMerge(r, kies(r, 'behouden', 'mijn'))
    expect(ids(lijst(behouden, R, 'doen'))).toEqual([i(1)])
    const weg = resolveMerge(r, kies(r, 'weglaten', 'mijn'))
    expect(JSON.stringify(weg)).not.toContain(i(1))
  })

  it('F3: een item van een andere fase in de verwijderde fase geplaatst (B-68 punt 1)', () => {
    const b = wijzig(basisPlan(), (p) => lijst(p, G, 'doen').push({ id: i(1), html: '<p>a</p>' }))
    const r = merge(b, wijzig(b, (p) => verplaats(p, i(1), R, 'doen')), wijzig(b, (p) => zonderFase(p, R)))
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'fase', onderdeelId: R, voorselectie: null }])
    // Fase verwijderen: het item bestaat aan beide kanten, dus het verdwijnt niet, maar gaat terug naar zijn plaats bij de ander.
    const weg = resolveMerge(r, kies(r, 'weglaten', 'mijn'))
    expect(ids(lijst(weg, G, 'doen'))).toEqual([i(1)])
    expect(ids(lijst(resolveMerge(r, kies(r, 'behouden', 'mijn')), R, 'doen'))).toEqual([i(1)])
  })

  it.each([
    ['mijn verwijdert O', false],
    ['de ander verwijdert O', true],
  ] as const)('F3, B-68 punt 1: %s, de andere kant verplaatste een item uit O naar R; het item blijft in R', (_n, gespiegeld) => {
    // Het scenario van de PO-vraag: A verwijdert Oranje, B verplaatst een item uit Oranje naar Rood.
    const b = wijzig(basisPlan(), (p) => lijst(p, O, 'doen').push({ id: i(1), html: '<p>a</p>' }, { id: i(2), html: '<p>b</p>' }))
    const verwijdert = wijzig(b, (p) => zonderFase(p, O))
    const verplaatst = wijzig(b, (p) => verplaats(p, i(1), R, 'signalen'))
    const r = gespiegeld ? merge(b, verplaatst, verwijdert) : merge(b, verwijdert, verplaatst)
    // Eén conflict, op de fase (die verloor een item aan de verplaatsende kant). Geen tweede vraag voor het item.
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'fase', onderdeelId: O, voorselectie: null }])
    expect(r.automatisch).toContainEqual({ soort: 'plaats', onderdeel: 'item', onderdeelId: i(1), faseId: R, veld: null, kant: gespiegeld ? 'mijn' : 'ander' })

    const weg = resolveMerge(r, kies(r, 'weglaten', 'mijn'))
    expect(ids(weg.fasen)).toEqual([G, R])
    expect(ids(lijst(weg, R, 'signalen'))).toEqual([i(1)])
    // i2 bleef in O en gaat mee met de fase.
    expect(JSON.stringify(weg)).not.toContain(i(2))

    const behouden = resolveMerge(r, kies(r, 'behouden', 'mijn'))
    expect(ids(lijst(behouden, R, 'signalen'))).toEqual([i(1)])
    // De fase zoals de bewarende kant ze had: zonder i1.
    expect(ids(lijst(behouden, O, 'doen'))).toEqual([i(2)])
  })

  it('F3, B-68 punt 1: zelfs verplaatst én gewijzigd blijft het item zonder eigen vraag waar de andere kant het zette', () => {
    const b = wijzig(basisPlan(), (p) => lijst(p, O, 'doen').push({ id: i(1), html: '<p>a</p>' }))
    const r = merge(b, wijzig(b, (p) => zonderFase(p, O)), wijzig(b, (p) => (verplaats(p, i(1), G, 'doen'), zetHtml(p, i(1), '<p>a2</p>'))))
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'fase', onderdeelId: O, voorselectie: null }])
    expect(lijst(resolveMerge(r, kies(r, 'weglaten', 'mijn')), G, 'doen')).toEqual([{ id: i(1), html: '<p>a2</p>' }])
  })

  it('F3, B-68 punt 1: het item zonder eigen fase blijft een eigen F3 als de andere kant het los verwijderde', () => {
    // De andere kant houdt O, maar haalde het item eruit: dat is een gewone itemverwijdering, geen fase.
    const b = wijzig(basisPlan(), (p) => lijst(p, O, 'doen').push({ id: i(1), html: '<p>a</p>' }))
    const r = merge(b, wijzig(b, (p) => (lijst(p, O, 'doen').length = 0)), wijzig(b, (p) => verplaats(p, i(1), R, 'doen')))
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'item', onderdeelId: i(1), voorselectie: null }])
  })

  describe('F2 aan beide kanten, zodat er geen fase overblijft (B-68 punt 2)', () => {
    const b = wijzig(basisPlan(), (p) => {
      p.fasen = [fase(p, G), fase(p, O)]
      lijst(p, G, 'doen').push({ id: i(1), html: '<p>groen</p>' })
      lijst(p, O, 'signalen').push({ id: i(2), html: '<p>oranje</p>' })
      p.contacten.push({ id: c(1), rol: 'Wacht', faseIds: [G, O] })
    })
    // Mijn verwijdert G, de ander O; geen van beide raakte de fase die hij hield.
    const mijn = wijzig(b, (p) => zonderFase(p, G))
    const ander = wijzig(b, (p) => zonderFase(p, O))

    it('geeft één conflict "welke fase blijft", zonder voorselectie en zonder bulk', () => {
      const r = merge(b, mijn, ander)
      expect(r.conflicten).toHaveLength(1)
      const k = r.conflicten[0]
      expect(k).toMatchObject({ id: 'laatsteFase', soort: 'laatsteFase', onderdeel: 'fase', onderdeelId: null, faseId: null, veld: null, voorselectie: null, bulk: false })
      expect(ids(k.mijn as { id: string }[])).toEqual([O])
      expect(ids(k.ander as { id: string }[])).toEqual([G])
      expect(fout(() => resolveMerge(r, new Map()))).toBe('open-conflict')
      expect(fout(() => resolveMerge(r, new Map([['laatsteFase', 'behouden']])))).toBe('ongeldige-keuze')
    })

    it('de gekozen fase blijft met haar items zoals de bewarende kant ze had; C3 ruimt de andere op', () => {
      const r = merge(b, mijn, ander)
      const vanMij = resolveMerge(r, new Map([['laatsteFase', 'mijn']]))
      expect(ids(vanMij.fasen)).toEqual([O])
      expect(ids(lijst(vanMij, O, 'signalen'))).toEqual([i(2)])
      expect(vanMij.contacten[0].faseIds).toEqual([O])
      expect(JSON.stringify(vanMij)).not.toContain(i(1))
      const vanAnder = resolveMerge(r, new Map([['laatsteFase', 'ander']]))
      expect(ids(vanAnder.fasen)).toEqual([G])
      expect(ids(lijst(vanAnder, G, 'doen'))).toEqual([i(1)])
      expect(vanAnder.contacten[0].faseIds).toEqual([G])
      expect(isValidPayloadV1(vanAnder) && hasUniqueIds(vanAnder)).toBe(true)
    })

    it('meer fasen aan één kant: de keuze houdt alle fasen van die kant', () => {
      const b3 = basisPlan()
      const r = merge(b3, wijzig(b3, (p) => (zonderFase(p, G), zonderFase(p, O))), wijzig(b3, (p) => zonderFase(p, R)))
      expect(kort(r.conflicten)).toEqual([{ soort: 'laatsteFase', onderdeel: 'fase', onderdeelId: null, voorselectie: null }])
      expect(ids(resolveMerge(r, new Map([['laatsteFase', 'ander']])).fasen)).toEqual([G, O])
      expect(ids(resolveMerge(r, new Map([['laatsteFase', 'mijn']])).fasen)).toEqual([R])
    })

    it('gespiegeld: hetzelfde conflict met mijn en ander omgewisseld', () => {
      const heen = merge(b, mijn, ander).conflicten[0]
      const terug = merge(b, ander, mijn).conflicten[0]
      expect(terug.id).toBe(heen.id)
      expect(terug.mijn).toEqual(heen.ander)
      expect(terug.ander).toEqual(heen.mijn)
    })

    it('raakte één kant zijn fase wel, dan is het geen laatsteFase maar F3', () => {
      const r = merge(b, wijzig(mijn, (p) => (fase(p, O).naam = 'Let op')), ander)
      expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'fase', onderdeelId: O, voorselectie: null }])
    })
  })

  describe('F2 alleen als de andere kant niets aan de fase raakte (B-68 punt 3)', () => {
    const b = wijzig(basisPlan(), (p) => {
      lijst(p, R, 'doen').push({ id: i(1), html: '<p>1</p>' }, { id: i(2), html: '<p>2</p>' })
      p.contacten.push({ id: c(1), rol: 'Wacht', faseIds: [R] })
    })
    const gevallen: [string, (p: SignaleringsplanPayload) => void][] = [
      ['de volgorde van de items', (p) => lijst(p, R, 'doen').reverse()],
      ['een item eruit gehaald', (p) => verplaats(p, i(1), G, 'doen')],
      ['een item verwijderd', (p) => (lijst(p, R, 'doen').length = 1)],
      ['een onbekend veld op de fase', (p) => (fase(p, R).extra = 1)],
      ['een onbekend veld op een item', (p) => (lijst(p, R, 'doen')[0].extra = 1)],
      ['de toon', (p) => (fase(p, R).toon = 'paars')],
      ['een verwijzende contactpersoon gewijzigd', (p) => (p.contacten[0].telefoon = '+32 000 33 33 33')],
      ['een nieuwe verwijzende contactpersoon', (p) => p.contacten.push({ id: c(2), rol: 'Buur', faseIds: [R] })],
    ]
    it.each(gevallen)('%s: F3, geen F2', (_n, f) => {
      const r = merge(b, wijzig(b, (p) => zonderFase(p, R)), wijzig(b, f))
      expect(r.conflicten.map((k) => [k.soort, k.onderdeelId])).toContainEqual(['bestaan', R])
    })
    it('niets geraakt: F2, automatisch verwijderd', () => {
      const r = merge(b, wijzig(b, (p) => zonderFase(p, R)), wijzig(b, (p) => (fase(p, G).naam = 'Rustig')))
      expect(r.conflicten).toEqual([])
      expect(ids(r.voorstel.fasen)).toEqual([G, O])
    })
  })

  it('F3: de andere kant voegde de verwijderde fase toe aan een contactpersoon (open punt 2 van het bouwplan)', () => {
    const b = wijzig(basisPlan(), (p) => p.contacten.push({ id: c(1), rol: 'Wacht', faseIds: [O] }))
    const r = merge(b, wijzig(b, (p) => zonderFase(p, R)), wijzig(b, (p) => (p.contacten[0].faseIds = [O, R])))
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'fase', onderdeelId: R, voorselectie: null }])
    expect(resolveMerge(r, kies(r, 'behouden', 'mijn')).contacten[0].faseIds).toEqual([O, R])
    expect(resolveMerge(r, kies(r, 'weglaten', 'mijn')).contacten[0].faseIds).toEqual([O])
  })

  it('A4 voor een fase: zonder basis behouden of weglaten, haar items volgen zonder eigen conflict', () => {
    const mijn = wijzig(basisPlan(), (p) => {
      p.fasen.push(nieuweFase(P, 'Herstel', 'paars'))
      lijst(p, P, 'doen').push({ id: i(1), html: '<p>a</p>' })
    })
    const r = merge(null, mijn, basisPlan())
    expect(kort(r.conflicten)).toEqual([{ soort: 'geenBasis', onderdeel: 'fase', onderdeelId: P, voorselectie: null }])
    expect(ids(lijst(resolveMerge(r, kies(r, 'behouden', 'mijn')), P, 'doen'))).toEqual([i(1)])
  })
})

describe('items: bestaan en plaats', () => {
  const b = wijzig(basisPlan(), (p) => lijst(p, G, 'doen').push({ id: i(1), html: '<p>a</p>' }, { id: i(2), html: '<p>b</p>' }))

  it('verwijderd tegenover ongewijzigd: verwijderd (F2)', () => {
    const r = merge(b, b, wijzig(b, (p) => (lijst(p, G, 'doen').length = 1)))
    expect(r.conflicten).toEqual([])
    expect(ids(lijst(r.voorstel, G, 'doen'))).toEqual([i(1)])
  })

  it('verwijderd tegenover verplaatst: conflict (F3)', () => {
    const r = merge(b, wijzig(b, (p) => verplaats(p, i(2), O, 'doen')), wijzig(b, (p) => (lijst(p, G, 'doen').length = 1)))
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'item', onderdeelId: i(2), voorselectie: null }])
  })

  it('verwijderd tegenover alleen herordend binnen de lijst: verwijderd (de plaats is fase en lijst)', () => {
    const r = merge(b, wijzig(b, (p) => verplaats(p, i(2), G, 'doen', 0)), wijzig(b, (p) => (lijst(p, G, 'doen').length = 1)))
    expect(r.conflicten).toEqual([])
    expect(ids(lijst(r.voorstel, G, 'doen'))).toEqual([i(1)])
  })

  it('plaats: naar dezelfde plaats aan beide kanten is geen conflict (A2)', () => {
    const r = merge(b, wijzig(b, (p) => verplaats(p, i(1), R, 'triggers')), wijzig(b, (p) => verplaats(p, i(1), R, 'triggers')))
    expect(r.conflicten).toEqual([])
    expect(ids(lijst(r.voorstel, R, 'triggers'))).toEqual([i(1)])
  })

  it('plaats: naar verschillende plaatsen geeft een conflict "plaats" zonder voorselectie', () => {
    const r = merge(b, wijzig(b, (p) => verplaats(p, i(1), R, 'triggers')), wijzig(b, (p) => verplaats(p, i(1), O, 'signalen')))
    expect(r.conflicten).toEqual([
      expect.objectContaining({ soort: 'plaats', onderdeel: 'item', onderdeelId: i(1), voorselectie: null, bulk: false, mijn: { faseId: R, lijst: 'triggers' }, ander: { faseId: O, lijst: 'signalen' } }),
    ])
    expect(ids(lijst(resolveMerge(r, kies(r, 'behouden', 'ander')), O, 'signalen'))).toEqual([i(1)])
    expect(ids(lijst(resolveMerge(r, kies(r, 'behouden', 'mijn')), R, 'triggers'))).toEqual([i(1)])
  })

  it('plaats: een item verschijnt nooit twee keer en verdwijnt nooit door een verplaatsing', () => {
    const r = merge(b, wijzig(b, (p) => verplaats(p, i(1), R, 'triggers')), wijzig(b, (p) => zetHtml(p, i(1), '<p>a2</p>')))
    const alle = r.voorstel.fasen.flatMap((f) => LIJSTEN.flatMap((l) => ids(f[l])))
    expect(alle.filter((x) => x === i(1))).toHaveLength(1)
    expect(lijst(r.voorstel, R, 'triggers')).toEqual([{ id: i(1), html: '<p>a2</p>' }])
  })
})

describe('volgorde: V1 tot V3', () => {
  it('V1 en V2 voor fasen (PO-beslissing: een fase verplaatst)', () => {
    const v1 = merge(basisPlan(), basisPlan(), wijzig(basisPlan(), (p) => p.fasen.reverse()))
    expect(ids(v1.voorstel.fasen)).toEqual([R, O, G])
    expect(v1.automatisch).toContainEqual({ soort: 'volgorde', onderdeel: 'fase', onderdeelId: null, faseId: null, veld: null, kant: 'ander' })

    const v2 = merge(basisPlan(), wijzig(basisPlan(), (p) => p.fasen.reverse()), wijzig(basisPlan(), (p) => (p.fasen = [fase(p, O), fase(p, G), fase(p, R)])))
    expect(v2.conflicten).toEqual([expect.objectContaining({ id: 'volgorde:fasen', soort: 'volgorde', onderdeel: 'fase', voorselectie: null, bulk: false, mijn: [R, O, G], ander: [O, G, R] })])
    expect(ids(resolveMerge(v2, new Map([['volgorde:fasen', 'ander']])).fasen)).toEqual([O, G, R])
  })

  it('V2 per lijst van items, en V3 voor een nieuw item', () => {
    const b = wijzig(basisPlan(), (p) => lijst(p, O, 'doen').push({ id: i(1), html: '<p>1</p>' }, { id: i(2), html: '<p>2</p>' }, { id: i(3), html: '<p>3</p>' }))
    const r = merge(
      b,
      wijzig(b, (p) => verplaats(p, i(3), O, 'doen', 0)),
      wijzig(b, (p) => {
        verplaats(p, i(1), O, 'doen')
        lijst(p, O, 'doen').splice(1, 0, { id: i(4), html: '<p>4</p>' })
      }),
    )
    // Mijn [3, 1, 2]; ander [2, 4, 3, 1].
    expect(r.conflicten).toEqual([expect.objectContaining({ id: `volgorde:${O}:doen`, soort: 'volgorde', onderdeel: 'item', faseId: O, veld: 'doen', voorselectie: null })])
    expect(ids(lijst(resolveMerge(r, new Map([[r.conflicten[0].id, 'mijn']])), O, 'doen'))).toEqual([i(3), i(1), i(2), i(4)])
    expect(ids(lijst(resolveMerge(r, new Map([[r.conflicten[0].id, 'ander']])), O, 'doen'))).toEqual([i(2), i(4), i(3), i(1)])
  })

  it('V1 voor contactpersonen en V3 voor een nieuwe contactpersoon', () => {
    const b = wijzig(basisPlan(), (p) => p.contacten.push({ id: c(1), rol: 'a', faseIds: [] }, { id: c(2), rol: 'b', faseIds: [] }))
    const r = merge(b, wijzig(b, (p) => p.contacten.reverse()), wijzig(b, (p) => p.contacten.unshift({ id: c(3), rol: 'c', faseIds: [] })))
    expect(r.conflicten).toEqual([])
    expect(ids(r.voorstel.contacten)).toEqual([c(3), c(2), c(1)])
  })
})

describe('contactpersonen: bestaan en faseIds', () => {
  const b = wijzig(basisPlan(), (p) => p.contacten.push({ id: c(1), rol: 'Mama', telefoon: '+32 000 11 11 11', faseIds: [O, R] }))

  it('F3: verwijderd tegenover gewijzigd', () => {
    const r = merge(b, wijzig(b, (p) => (p.contacten = [])), wijzig(b, (p) => (p.contacten[0].telefoon = '+32 000 99 99 99')))
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'contact', onderdeelId: c(1), voorselectie: null }])
  })

  it('F2: verwijderd tegenover ongewijzigd', () => {
    const r = merge(b, wijzig(b, (p) => (p.contacten = [])), b)
    expect(r.conflicten).toEqual([])
    expect(r.voorstel.contacten).toEqual([])
  })

  it('faseIds als verzameling: toevoegen en weghalen aan verschillende kanten, nooit een conflict', () => {
    const r = merge(b, wijzig(b, (p) => (p.contacten[0].faseIds = [R])), wijzig(b, (p) => (p.contacten[0].faseIds = [O, R, G])))
    expect(r.conflicten).toEqual([])
    expect(r.voorstel.contacten[0].faseIds).toEqual([R, G])
  })

  it('C3: de andere kant verwijderde R (F2); c1.faseIds = [R] wordt []', () => {
    const b3 = wijzig(basisPlan(), (p) => p.contacten.push({ id: c(1), rol: 'Wacht', faseIds: [R] }))
    const r = merge(b3, b3, wijzig(b3, (p) => zonderFase(p, R)))
    expect(r.conflicten).toEqual([])
    expect(resolveMerge(r, new Map()).contacten[0].faseIds).toEqual([])
  })

  it('C3 ruimt ook een id op die al verweesd was in de invoer (alleen bij samenvoegen)', () => {
    const wees = id(0xdead)
    const b3 = wijzig(basisPlan(), (p) => p.contacten.push({ id: c(1), rol: 'Wacht', faseIds: [wees, O] }))
    expect(resolveMerge(merge(b3, b3, b3), new Map()).contacten[0].faseIds).toEqual([O])
  })
})

describe('onbekende velden', () => {
  it('die van mijn blijven, die alleen bij de ander staan komen erbij, nooit een conflict', () => {
    const b = wijzig(basisPlan(), (p) => lijst(p, G, 'doen').push({ id: i(1), html: '<p>a</p>' }))
    const mijn = wijzig(b, (p) => {
      p.extraPlan = 'mijn'
      p.kop.extraKop = 'mijn'
      fase(p, G).extraFase = { a: 1 }
      lijst(p, G, 'doen')[0].extraItem = 'mijn'
    })
    const ander = wijzig(b, (p) => {
      p.extraPlan = 'ander'
      p.alleenAnder = [1, 2]
      fase(p, G).extraFase = { a: 2 }
      lijst(p, G, 'doen')[0].nogIets = true
    })
    const r = merge(b, mijn, ander)
    expect(r.conflicten).toEqual([])
    expect(r.voorstel).toMatchObject({ extraPlan: 'mijn', alleenAnder: [1, 2], kop: { extraKop: 'mijn' } })
    expect(fase(r.voorstel, G).extraFase).toEqual({ a: 1 })
    expect(lijst(r.voorstel, G, 'doen')[0]).toEqual({ id: i(1), html: '<p>a</p>', extraItem: 'mijn', nogIets: true })
  })

  it('__proto__ en constructor als onbekende sleutel vervuilen geen prototype', () => {
    const vreemd = JSON.parse('{"__proto__":{"vervuild":true},"constructor":{"prototype":{"vervuild":true}}}') as Record<string, unknown>
    const mijn = { ...basisPlan(), ...vreemd } as SignaleringsplanPayload
    const r = merge(basisPlan(), mijn, basisPlan())
    const klaar = resolveMerge(r, new Map())
    expect(({} as Record<string, unknown>).vervuild).toBeUndefined()
    expect(Object.prototype.hasOwnProperty.call(klaar, '__proto__')).toBe(true)
    expect(Object.getPrototypeOf(klaar)).toBe(Object.prototype)
  })
})

describe('item.html na de sanitizer (§11.3 punt 9)', () => {
  const b = wijzig(basisPlan(), (p) => lijst(p, R, 'nietDoen').push({ id: i(6), html: '<p>Niet aanraken</p>' }))

  it('alleen opmaak aan één kant: A1', () => {
    const r = merge(b, wijzig(b, (p) => zetHtml(p, i(6), '<p><strong>Niet</strong> aanraken</p>')), b)
    expect(r.conflicten).toEqual([])
    expect(htmls(r.voorstel, R, 'nietDoen')).toEqual(['<p><strong>Niet</strong> aanraken</p>'])
  })

  it('een verschil dat de sanitizer wegneemt, is geen wijziging', () => {
    const r = merge(b, wijzig(b, (p) => zetHtml(p, i(6), '<p onclick="x()">Niet aanraken</p>')), wijzig(b, (p) => zetHtml(p, i(6), '<p class="y">Niet aanraken</p>')))
    expect(r.conflicten).toEqual([])
    expect(htmls(r.voorstel, R, 'nietDoen')).toEqual(['<p>Niet aanraken</p>'])
  })

  it('een <img src> of onclick komt niet in het conflict en niet in het voorstel', () => {
    const r = merge(
      b,
      wijzig(b, (p) => zetHtml(p, i(6), '<p onclick="alert(1)"><strong>Niet</strong> <img src="https://voorbeeld.invalid/x.png">aanraken</p>')),
      wijzig(b, (p) => zetHtml(p, i(6), '<p><a href="javascript:alert(1)">Weg</a><script>alert(1)</script></p>')),
    )
    const tekst = JSON.stringify(r)
    for (const verboden of ['onclick', '<img', 'src=', 'https://', 'javascript:', '<script', '<a ']) expect(tekst).not.toContain(verboden)
    expect(r.conflicten[0]).toMatchObject({ mijn: '<p><strong>Niet</strong> aanraken</p>', ander: '<p>Weg</p>' })
  })
})

describe('regel W voor de weergave (§11.3 punt 10)', () => {
  type V = 'bord' | 'leesversie' | undefined
  const waarden: V[] = ['bord', 'leesversie', undefined]
  const basissen: (V | 'geen')[] = ['bord', 'leesversie', undefined, 'geen']
  const tijden = [
    [T10, T11],
    [T11, T10],
    [T10, T10],
  ] as const
  const metView = (v: V) => wijzig(basisPlan(), (p) => (v === undefined ? delete p.view : (p.view = v)))
  const norm = (v: V) => v ?? 'bord'

  const gevallen = basissen.flatMap((b) => waarden.flatMap((m) => waarden.flatMap((a) => tijden.map(([tm, ta]) => [b, m, a, tm, ta] as const))))

  it.each(gevallen)('basis %s, mijn %s, ander %s, tijden %s / %s', (b, m, a, tm, ta) => {
    const r = merge(b === 'geen' ? null : metView(b), metView(m), metView(a), tm, ta)
    let verwacht: string
    if (norm(m) === norm(a)) verwacht = norm(m)
    else if (b !== 'geen' && norm(b) === norm(m)) verwacht = norm(a)
    else if (b !== 'geen' && norm(b) === norm(a)) verwacht = norm(m)
    else verwacht = ta > tm ? norm(a) : norm(m)
    expect(norm(r.voorstel.view)).toBe(verwacht)
    expect(r.conflicten).toEqual([])
    expect(r.automatisch.some((x) => x.veld === 'view')).toBe(false)
  })

  it('een ontbrekend view blijft ontbreken als niemand het wijzigde', () => {
    expect(hasView(merge(basisPlan(), basisPlan(), basisPlan()).voorstel)).toBe(false)
  })
  const hasView = (p: object) => Object.prototype.hasOwnProperty.call(p, 'view')
})

describe('commutativiteit (§11.3 punt 3)', () => {
  const b = wijzig(basisPlan(), (p) => {
    lijst(p, G, 'doen').push({ id: i(1), html: '<p>1</p>' }, { id: i(2), html: '<p>2</p>' })
    lijst(p, O, 'signalen').push({ id: i(3), html: '<p>3</p>' })
    p.contacten.push({ id: c(1), rol: 'Mama', telefoon: '+32 000 11 11 11', faseIds: [R] })
  })
  const paren: [string, SignaleringsplanPayload, SignaleringsplanPayload][] = [
    ['tekst en nieuw item', wijzig(b, (p) => zetHtml(p, i(1), '<p>1b</p>')), wijzig(b, (p) => lijst(p, G, 'doen').push({ id: i(9), html: '<p>9</p>' }))],
    ['rol en telefoon', wijzig(b, (p) => (p.contacten[0].rol = 'Moeder')), wijzig(b, (p) => (p.contacten[0].telefoon = '+32 000 22 22 22'))],
    ['fase verwijderd en kop gewijzigd', wijzig(b, (p) => zonderFase(p, O)), wijzig(b, (p) => (p.kop.voornaam = 'Rob'))],
    ['verplaatst en herordend', wijzig(b, (p) => verplaats(p, i(1), R, 'triggers')), wijzig(b, (p) => p.fasen.reverse())],
    ['nieuwe fase en faseIds', wijzig(b, (p) => p.fasen.push(nieuweFase(P, 'Herstel', 'paars'))), wijzig(b, (p) => (p.contacten[0].faseIds = [R, G]))],
    ['view en item', wijzig(b, (p) => (p.view = 'leesversie')), wijzig(b, (p) => zetHtml(p, i(3), '<p><em>3</em></p>'))],
    ['nieuw aan beide kanten na een ander anker', wijzig(b, (p) => lijst(p, G, 'doen').unshift({ id: i(7), html: '<p>7</p>' })), wijzig(b, (p) => lijst(p, G, 'doen').push({ id: i(8), html: '<p>8</p>' }))],
    ['onbekend veld aan één kant', wijzig(b, (p) => (p.kop.extra = 1)), wijzig(b, (p) => (fase(p, R).omschrijving = 'Nood'))],
    ['contact verwijderd tegenover ongewijzigd', wijzig(b, (p) => (p.contacten = [])), wijzig(b, (p) => zetHtml(p, i(2), '<p>2b</p>'))],
  ]

  it.each(paren)('zonder conflict, %s: merge(b, A, B) en merge(b, B, A) hebben dezelfde inhoud', (_n, A, B) => {
    const heen = merge(b, A, B)
    const terug = merge(b, B, A)
    expect(heen.conflicten).toEqual([])
    expect(terug.conflicten).toEqual([])
    expect(inhoud(heen.voorstel)).toBe(inhoud(terug.voorstel))
  })

  it('nieuw aan beide kanten na hetzelfde anker: dezelfde onderdelen, die van mijn eerst (bewust uitgezonderd)', () => {
    const A = wijzig(b, (p) => lijst(p, G, 'doen').push({ id: i(7), html: '<p>7</p>' }))
    const B = wijzig(b, (p) => lijst(p, G, 'doen').push({ id: i(8), html: '<p>8</p>' }))
    expect(ids(lijst(merge(b, A, B).voorstel, G, 'doen'))).toEqual([i(1), i(2), i(7), i(8)])
    expect(ids(lijst(merge(b, B, A).voorstel, G, 'doen'))).toEqual([i(1), i(2), i(8), i(7)])
  })

  it('een onbekende sleutel met een andere waarde aan beide kanten: mijn wint (bewust uitgezonderd)', () => {
    const A = wijzig(b, (p) => (p.kop.extra = 'a'))
    const B = wijzig(b, (p) => (p.kop.extra = 'b'))
    expect(merge(b, A, B).voorstel.kop.extra).toBe('a')
    expect(merge(b, B, A).voorstel.kop.extra).toBe('b')
  })

  it('view bij gelijke updatedAt: mijn wint (bewust uitgezonderd)', () => {
    const A = wijzig(basisPlan(), (p) => (p.view = 'leesversie'))
    const B = wijzig(basisPlan(), (p) => (p.view = 'bord'))
    expect(merge(null, A, B, T10, T10).voorstel.view).toBe('leesversie')
    expect(merge(null, B, A, T10, T10).voorstel.view).toBe('bord')
  })

  it.each(voorbeelden().filter((v) => v.conflicten.length > 0).map((v) => [v.nr, v] as const))(
    'met conflict, voorbeeld %i: dezelfde conflicten, met mijn en ander omgewisseld',
    (_nr, v) => {
      const heen = mergePlan(v.input).conflicten
      const terug = mergePlan(omgekeerd(v.input)).conflicten
      expect(terug.map((k) => k.id)).toEqual(heen.map((k) => k.id))
      terug.forEach((k, n) => {
        expect(k.mijn).toEqual(heen[n].ander)
        expect(k.ander).toEqual(heen[n].mijn)
        expect(k.voorselectie).toBe(heen[n].voorselectie)
      })
    },
  )

  it.each(ROOD_SOORTEN.flatMap((s) => ROOD_VARIANTEN.map((v) => [s, v] as const)))('met conflict, rood-tabel %s / %s: gespiegeld', (s, v) => {
    const input = roodScenario(s, v)
    const heen = mergePlan(input).conflicten
    const terug = mergePlan(omgekeerd(input)).conflicten
    expect(new Set(terug.map((k) => k.id))).toEqual(new Set(heen.map((k) => k.id)))
  })
})

describe('idempotent (§11.3 punt 4)', () => {
  const A = wijzig(basisPlan(), (p) => {
    lijst(p, G, 'doen').push({ id: i(1), html: '<p><strong>1</strong></p>' })
    p.contacten.push({ id: c(1), rol: 'Wacht', faseIds: [R] })
    p.view = 'leesversie'
    p.onbekend = { x: 1 }
  })
  const B = wijzig(A, (p) => {
    zetHtml(p, i(1), '<p>1</p>')
    p.fasen.reverse()
    zonderFase(p, O)
    p.contacten[0].faseIds = [G, R]
    p.view = 'bord'
  })

  it('merge(b, A, A) = A, zonder conflicten', () => {
    for (const basis of [basisPlan(), null, B]) {
      const r = merge(basis, A, A)
      expect(r.conflicten).toEqual([])
      expect(inhoud(resolveMerge(r, new Map()))).toBe(inhoud(A))
    }
  })

  it('merge(A, A, B) = B en merge(A, B, A) = B', () => {
    expect(inhoud(resolveMerge(merge(A, A, B), new Map()))).toBe(inhoud(B))
    expect(inhoud(resolveMerge(merge(A, B, A), new Map()))).toBe(inhoud(B))
  })
})

describe('nooit automatisch: rood en elke andere fase (AC 3, §4.3, §11.3 punt 2)', () => {
  it.each(ROOD_SOORTEN.flatMap((s) => ROOD_VARIANTEN.map((v) => [s, v] as const)))('%s op variant %s', (soort, variant) => {
    const r = mergePlan(roodScenario(soort, variant))
    expect(r.conflicten.length).toBeGreaterThanOrEqual(1)
    for (const k of r.conflicten) {
      expect(k.voorselectie).toBeNull()
      expect(k.bulk).toBe(false)
    }
    expect(fout(() => resolveMerge(r, new Map()))).toBe('open-conflict')
  })

  it('de conflicten verwijzen naar de juiste fase', () => {
    expect(mergePlan(roodScenario('naam', 'rood')).conflicten[0]).toMatchObject({ onderdeel: 'fase', onderdeelId: R, veld: 'naam' })
    expect(mergePlan(roodScenario('F3', 'hernoemd')).conflicten[0]).toMatchObject({ soort: 'bestaan', onderdeelId: R })
    expect(mergePlan(roodScenario('V2', 'roodAanEenKant')).conflicten[0]).toMatchObject({ soort: 'volgorde', faseId: O })
    expect(mergePlan(roodScenario('plaats', 'groen')).conflicten[0]).toMatchObject({ soort: 'plaats', onderdeelId: i(10) })
  })
})

describe('resolveMerge', () => {
  it('weigert een keuze die niet bij het soort conflict past', () => {
    const r = mergePlan(voorbeelden().find((x) => x.nr === 2)!.input)
    expect(fout(() => resolveMerge(r, new Map([[r.conflicten[0].id, 'behouden']])))).toBe('ongeldige-keuze')
    const drie = mergePlan(voorbeelden().find((x) => x.nr === 3)!.input)
    expect(fout(() => resolveMerge(drie, new Map([[drie.conflicten[0].id, 'mijn']])))).toBe('ongeldige-keuze')
  })

  it('weigert een resultaat dat niet uit mergePlan komt', () => {
    const r = mergePlan(voorbeelden()[0].input)
    expect(fout(() => resolveMerge({ ...r }, new Map()))).toBe('ongeldig')
  })

  it('een wijziging van de invoer na mergePlan verandert het resultaat niet', () => {
    const v = voorbeelden()[0]
    const r = mergePlan(v.input)
    v.input.ander.fasen.length = 0
    expect(ids(resolveMerge(r, new Map()).fasen)).toEqual([G, O, R])
  })

  it('weigert een ongeldige invoer met alleen een code', () => {
    expect(fout(() => merge(basisPlan(), { ...basisPlan(), fasen: [] }, basisPlan()))).toBe('ongeldig')
    expect(fout(() => merge(basisPlan(), basisPlan(), null as unknown as SignaleringsplanPayload))).toBe('ongeldig')
    const dubbel = wijzig(basisPlan(), (p) => (fase(p, O).id = G))
    expect(fout(() => merge(dubbel, basisPlan(), basisPlan()))).toBe('ongeldig')
  })

  it('geen-fasen blijft alleen als verdediging: keuzes die elke overgebleven fase weglaten (B-68)', () => {
    // Mijn verwijdert G en hernoemt O; de ander verwijdert O en laat G ongemoeid. G: F2, O: F3.
    // "Fase verwijderen" voor O laat dan geen fase over. Dat is geen PO-situatie van B-68 punt 2
    // (niet aan beide kanten F2), maar een combinatie van keuzes: weigeren met een eigen code.
    const b = wijzig(basisPlan(), (p) => (p.fasen = [fase(p, G), fase(p, O)]))
    const r = merge(b, wijzig(b, (p) => (zonderFase(p, G), (fase(p, O).naam = 'Spanning'))), wijzig(b, (p) => zonderFase(p, O)))
    expect(kort(r.conflicten)).toEqual([{ soort: 'bestaan', onderdeel: 'fase', onderdeelId: O, voorselectie: null }])
    expect(fout(() => resolveMerge(r, kies(r, 'weglaten', 'mijn')))).toBe('geen-fasen')
    expect(ids(resolveMerge(r, kies(r, 'behouden', 'mijn')).fasen)).toEqual([O])

    // Zonder basis (A4), elke kant een eigen fase, beide weggelaten.
    const zonder = merge(null, wijzig(b, (p) => zonderFase(p, G)), wijzig(b, (p) => zonderFase(p, O)))
    expect(zonder.conflicten.every((k) => k.soort === 'geenBasis')).toBe(true)
    expect(fout(() => resolveMerge(zonder, kies(zonder, 'weglaten', 'mijn')))).toBe('geen-fasen')
  })

  it('boven de schemalimiet: een eigen code `boven-limiet`, en het voorstel meldt het al (§4.5)', () => {
    const b = basisPlan()
    const zeven = (start: number) => (p: SignaleringsplanPayload) => {
      p.fasen = Array.from({ length: 7 }, (_, k) => nieuweFase(id(0x500 + start + k), `F${k}`, 'groen'))
    }
    // Elk een geldig plan met 7 fasen (boven de editorlimiet, onder de schemalimiet): samen 14.
    const r = merge(b, wijzig(b, zeven(0)), wijzig(b, zeven(10)))
    expect(r.conflicten).toEqual([])
    expect(r.bovenLimiet).toBe(true)
    expect(fout(() => resolveMerge(r, new Map()))).toBe('boven-limiet')

    // 30 + 30 nieuwe items in dezelfde lijst: 60.
    const dertig = (start: number) => (p: SignaleringsplanPayload) => {
      for (let k = 0; k < 30; k++) lijst(p, R, 'doen').push({ id: id(0x700 + start + k), html: '<p>x</p>' })
    }
    const r2 = merge(b, wijzig(b, dertig(0)), wijzig(b, dertig(100)))
    expect(r2.bovenLimiet).toBe(true)
    expect(fout(() => resolveMerge(r2, new Map()))).toBe('boven-limiet')

    // Aan de editorlimiet blijft het binnen de schemalimiet.
    expect(merge(b, b, b).bovenLimiet).toBe(false)
  })

  it('id\'s die in twee versies voor een ander soort onderdeel staan, geven ongeldig', () => {
    const r = merge(basisPlan(), wijzig(basisPlan(), (p) => p.fasen.push(nieuweFase(P, 'P', 'paars'))), wijzig(basisPlan(), (p) => lijst(p, G, 'doen').push({ id: P, html: '<p>x</p>' })))
    expect(fout(() => resolveMerge(r, new Map()))).toBe('ongeldig')
  })
})

describe('opmerkingen en geschiedenis', () => {
  it('mergePlanMeta voegt history en comments samen met mergeCollaboration; de rest komt van mijn', () => {
    const at = '2026-12-17T10:00:00.000Z'
    const ours = { envelope: { id: id(0xe), history: [{ by: null, at, summary: 'Plan bewerkt' }], comments: [] }, readOnly: false }
    const theirs = {
      envelope: { id: id(0xf), history: [{ by: null, at: T11, summary: 'Samengevoegd' }], comments: [{ id: id(0xc1), nodeId: R, by: null, at, text: 'x', resolved: false }] },
      readOnly: false,
    }
    const m = mergePlanMeta(ours, theirs)
    expect(m.envelope.id).toBe(id(0xe))
    expect((m.envelope.history as unknown[]).length).toBe(2)
    expect((m.envelope.comments as unknown[]).length).toBe(1)
  })

  it('planNodeIds geeft de id\'s waar een opmerking aan kan hangen', () => {
    const p = wijzig(basisPlan(), (q) => {
      lijst(q, G, 'doen').push({ id: i(1), html: '<p>a</p>' })
      q.contacten.push({ id: c(1), rol: 'x', faseIds: [] })
    })
    expect(planNodeIds(p)).toEqual(new Set([KOP, G, O, R, i(1), c(1)]))
  })
})
