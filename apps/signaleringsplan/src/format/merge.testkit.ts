/*
 * Gedeelde testgegevens voor de samenvoegtests (#176): een basisplan, de dertien voorbeelden van
 * spec signaleringsplan.md §4.4 en de rood-tabel van §4.3. Fictieve gegevens; telefoonnummers uit
 * de reeks `+32 000 …` die niet kan bestaan. Alleen voor tests: niets hier wordt door de app
 * geïmporteerd.
 */
import type { MergeInput, PlanConflict } from './merge'
import type { Fase, Item, Lijst, SignaleringsplanPayload } from './types'

export const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
export const KOP = id(0x1)
export const G = id(0x10)
export const O = id(0x11)
export const R = id(0x12)
export const P = id(0x13)
export const Q = id(0x14)
export const i = (n: number) => id(0x100 + n)
export const c = (n: number) => id(0x200 + n)

export const T10 = '2026-12-17T10:00:00.000Z'
export const T11 = '2026-12-17T11:00:00.000Z'

const lijsten = () => ({ signalen: [] as Item[], doen: [] as Item[], nietDoen: [] as Item[], triggers: [] as Item[] })

export const nieuweFase = (fid: string, naam: string, toon: Fase['toon'], omschrijving = ''): Fase => ({ id: fid, naam, toon, omschrijving, ...lijsten() })

/** Basis van alle voorbeelden: fasen G (groen), O (oranje), R (rood), zonder items of contactpersonen. */
export function basisPlan(): SignaleringsplanPayload {
  return {
    kop: { id: KOP, voornaam: 'Robin', achternaam: '', foto: null, opgesteldOp: '2026-12-16', evaluatieOp: '2027-06-01', opgesteldDoor: 'Team Vlinder' },
    fasen: [nieuweFase(G, 'Groen', 'groen', 'Rustig'), nieuweFase(O, 'Oranje', 'oranje', 'Spanning'), nieuweFase(R, 'Rood', 'rood', 'Crisis')],
    contacten: [],
  }
}

/** Kopie van `p` met een wijziging; de invoer blijft onaangeroerd. */
export function wijzig(p: SignaleringsplanPayload, f: (q: SignaleringsplanPayload) => void): SignaleringsplanPayload {
  const q = structuredClone(p)
  f(q)
  return q
}

export const fase = (p: SignaleringsplanPayload, fid: string): Fase => {
  const f = p.fasen.find((x) => x.id === fid)
  if (!f) throw new Error('testfout: fase ontbreekt')
  return f
}
export const lijst = (p: SignaleringsplanPayload, fid: string, l: Lijst): Item[] => fase(p, fid)[l]
export const htmls = (p: SignaleringsplanPayload, fid: string, l: Lijst) => lijst(p, fid, l).map((x) => x.html)
export const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id)
export const zonderFase = (p: SignaleringsplanPayload, fid: string) => {
  p.fasen = p.fasen.filter((f) => f.id !== fid)
}
export const zetHtml = (p: SignaleringsplanPayload, iid: string, html: string) => {
  for (const f of p.fasen) for (const l of ['signalen', 'doen', 'nietDoen', 'triggers'] as const) for (const x of f[l]) if (x.id === iid) x.html = html
}
export const verplaats = (p: SignaleringsplanPayload, iid: string, naarFase: string, naarLijst: Lijst, index = Infinity) => {
  let gevonden: Item | undefined
  for (const f of p.fasen)
    for (const l of ['signalen', 'doen', 'nietDoen', 'triggers'] as const) {
      const k = f[l].findIndex((x) => x.id === iid)
      if (k >= 0) gevonden = f[l].splice(k, 1)[0]
    }
  if (!gevonden) throw new Error('testfout: item ontbreekt')
  const doel = lijst(p, naarFase, naarLijst)
  doel.splice(Math.min(index, doel.length), 0, gevonden)
}

export interface Voorbeeld {
  nr: number
  input: MergeInput
  /** Verwachte conflicten (soort, onderdeel, onderdeelId, voorselectie); leeg = automatisch. */
  conflicten: Pick<PlanConflict, 'soort' | 'onderdeel' | 'onderdeelId' | 'voorselectie'>[]
}

const input = (basis: SignaleringsplanPayload | null, mijn: SignaleringsplanPayload, ander: SignaleringsplanPayload, mijnUpdatedAt = T10, anderUpdatedAt = T11): MergeInput => ({
  basis,
  mijn,
  ander,
  mijnUpdatedAt,
  anderUpdatedAt,
})

/**
 * De dertien voorbeelden van spec §4.4. "A" is mijn versie, "B" de andere. De verwachte inhoud
 * van het voorstel controleert merge.test.ts per nummer.
 */
export function voorbeelden(): Voorbeeld[] {
  const b1 = wijzig(basisPlan(), (p) => lijst(p, R, 'doen').push({ id: i(1), html: '<p>Geef ruimte</p>' }))
  const b3 = wijzig(basisPlan(), (p) => lijst(p, O, 'signalen').push({ id: i(3), html: '<p>Wordt stil</p>' }))
  const b4 = wijzig(basisPlan(), (p) => p.contacten.push({ id: c(1), rol: 'Mama', naam: '', telefoon: '+32 000 11 11 11', wanneer: '', faseIds: [] }))
  const b6 = wijzig(basisPlan(), (p) => p.contacten.push({ id: c(1), rol: 'Coördinator van wacht', naam: '', telefoon: '+32 000 00 00 00', wanneer: '', faseIds: [R] }))
  const b10 = wijzig(basisPlan(), (p) => lijst(p, R, 'nietDoen').push({ id: i(6), html: '<p>Niet aanraken</p>' }))
  const b12 = wijzig(basisPlan(), (p) => lijst(p, G, 'doen').push({ id: i(7), html: '<p>Wandelen</p>' }))

  return [
    {
      nr: 1,
      input: input(
        b1,
        wijzig(b1, (p) => zetHtml(p, i(1), '<p>Geef ruimte, blijf in de buurt</p>')),
        wijzig(b1, (p) => lijst(p, R, 'doen').push({ id: i(2), html: '<p>Bel de coördinator</p>' })),
      ),
      conflicten: [],
    },
    {
      nr: 2,
      input: input(b1, wijzig(b1, (p) => zetHtml(p, i(1), '<p>Geef ruimte (2 m)</p>')), wijzig(b1, (p) => zetHtml(p, i(1), '<p>Laat niet alleen</p>'))),
      conflicten: [{ soort: 'scalair', onderdeel: 'item', onderdeelId: i(1), voorselectie: null }],
    },
    {
      nr: 3,
      input: input(b3, wijzig(b3, (p) => (lijst(p, O, 'signalen').length = 0)), wijzig(b3, (p) => zetHtml(p, i(3), '<p>Wordt stil en trekt zich terug</p>'))),
      conflicten: [{ soort: 'bestaan', onderdeel: 'item', onderdeelId: i(3), voorselectie: null }],
    },
    {
      nr: 4,
      input: input(
        b4,
        wijzig(b4, (p) => (p.contacten[0].telefoon = '+32 000 22 22 22')),
        wijzig(b4, (p) => (p.contacten[0].rol = 'Moeder')),
      ),
      conflicten: [],
    },
    {
      nr: 5,
      input: input(basisPlan(), wijzig(basisPlan(), (p) => (fase(p, R).naam = 'Crisis')), wijzig(basisPlan(), (p) => zonderFase(p, R))),
      conflicten: [{ soort: 'bestaan', onderdeel: 'fase', onderdeelId: R, voorselectie: null }],
    },
    {
      nr: 6,
      input: input(
        b6,
        wijzig(b6, (p) => {
          p.fasen.push(nieuweFase(P, 'Herstel', 'paars'))
          p.contacten[0].faseIds = [R, P]
        }),
        wijzig(b6, (p) => (p.fasen = [fase(p, G), fase(p, R), fase(p, O)])),
      ),
      conflicten: [],
    },
    {
      nr: 7,
      input: input(basisPlan(), wijzig(basisPlan(), (p) => (fase(p, G).naam = 'Goed')), wijzig(basisPlan(), (p) => (fase(p, G).naam = 'Goed'))),
      conflicten: [],
    },
    {
      nr: 8,
      input: input(null, wijzig(basisPlan(), (p) => lijst(p, R, 'doen').push({ id: i(5), html: '<p>Rustige ruimte</p>' })), basisPlan()),
      conflicten: [{ soort: 'geenBasis', onderdeel: 'item', onderdeelId: i(5), voorselectie: null }],
    },
    {
      nr: 9,
      input: input(basisPlan(), wijzig(basisPlan(), (p) => (p.kop.evaluatieOp = '2027-05-01')), wijzig(basisPlan(), (p) => (p.kop.evaluatieOp = '2027-07-01'))),
      conflicten: [{ soort: 'scalair', onderdeel: 'kop', onderdeelId: KOP, voorselectie: 'mijn' }],
    },
    {
      nr: 10,
      input: input(
        b10,
        wijzig(b10, (p) => zetHtml(p, i(6), '<p><strong>Niet</strong> aanraken</p>')),
        wijzig(b10, (p) => zetHtml(p, i(6), '<p>Niet aanraken, ook niet op de schouder</p>')),
      ),
      conflicten: [{ soort: 'scalair', onderdeel: 'item', onderdeelId: i(6), voorselectie: null }],
    },
    {
      nr: 11,
      input: input(b10, wijzig(b10, (p) => zetHtml(p, i(6), '<p><strong>Niet</strong> aanraken</p>')), wijzig(b10, (p) => zetHtml(p, i(6), '<p><em>Niet</em> aanraken</p>'))),
      conflicten: [{ soort: 'scalair', onderdeel: 'item', onderdeelId: i(6), voorselectie: null }],
    },
    {
      nr: 12,
      input: input(b12, wijzig(b12, (p) => (p.view = 'leesversie')), wijzig(b12, (p) => zetHtml(p, i(7), '<p>Wandelen in het park</p>')), T10, T11),
      conflicten: [],
    },
    {
      nr: 13,
      input: input(null, wijzig(basisPlan(), (p) => (p.view = 'leesversie')), wijzig(basisPlan(), (p) => (p.view = 'bord')), T10, T11),
      conflicten: [],
    },
  ]
}

/* ---------- rood-tabel (spec §4.3, §11.3 punt 2) ---------- */

export type RoodSoort = 'naam' | 'omschrijving' | 'itemHtml' | 'F3' | 'V2' | 'plaats'
export type RoodVariant = 'rood' | 'hernoemd' | 'roodAanEenKant' | 'groen'

/**
 * Een conflict van een bepaalde soort op één fase. De fase heeft in de basis drie items in `doen`.
 * - `rood`: fase R met toon rood;
 * - `hernoemd`: dezelfde fase, in de basis al hernoemd naar "Crisis";
 * - `roodAanEenKant`: fase O, die alleen aan mijn kant de toon rood krijgt;
 * - `groen`: fase G, ter controle (dezelfde regel, geen uitzondering voor rood).
 */
export function roodScenario(soort: RoodSoort, variant: RoodVariant): MergeInput {
  const fid = variant === 'groen' ? G : variant === 'roodAanEenKant' ? O : R
  const basis = wijzig(basisPlan(), (p) => {
    lijst(p, fid, 'doen').push(
      { id: i(10), html: '<p>Eerste afspraak</p>' },
      { id: i(11), html: '<p>Tweede afspraak</p>' },
      { id: i(12), html: '<p>Derde afspraak</p>' },
    )
    if (variant === 'hernoemd') fase(p, R).naam = 'Crisis'
  })
  const kleur = (p: SignaleringsplanPayload) => {
    if (variant === 'roodAanEenKant') fase(p, O).toon = 'rood'
  }
  const [mijn, ander] = ((): [SignaleringsplanPayload, SignaleringsplanPayload] => {
    switch (soort) {
      case 'naam':
        return [wijzig(basis, (p) => ((fase(p, fid).naam = 'Noodfase'), kleur(p))), wijzig(basis, (p) => (fase(p, fid).naam = 'Alarm'))]
      case 'omschrijving':
        return [wijzig(basis, (p) => ((fase(p, fid).omschrijving = 'Gevaar'), kleur(p))), wijzig(basis, (p) => (fase(p, fid).omschrijving = 'Onveilig'))]
      case 'itemHtml':
        return [wijzig(basis, (p) => (zetHtml(p, i(10), '<p>Afstand houden</p>'), kleur(p))), wijzig(basis, (p) => zetHtml(p, i(10), '<p>Dichtbij blijven</p>'))]
      case 'F3':
        return [wijzig(basis, (p) => (zetHtml(p, i(10), '<p>Gewijzigd</p>'), kleur(p))), wijzig(basis, (p) => zonderFase(p, fid))]
      case 'V2':
        // Mijn: [i11, i10, i12]; ander: [i10, i12, i11].
        return [wijzig(basis, (p) => (verplaats(p, i(11), fid, 'doen', 0), kleur(p))), wijzig(basis, (p) => verplaats(p, i(11), fid, 'doen'))]
      case 'plaats':
        return [wijzig(basis, (p) => (verplaats(p, i(10), fid, 'signalen'), kleur(p))), wijzig(basis, (p) => verplaats(p, i(10), fid, 'triggers'))]
    }
  })()
  return { basis, mijn, ander, mijnUpdatedAt: T10, anderUpdatedAt: T11 }
}

export const ROOD_SOORTEN: RoodSoort[] = ['naam', 'omschrijving', 'itemHtml', 'F3', 'V2', 'plaats']
export const ROOD_VARIANTEN: RoodVariant[] = ['rood', 'hernoemd', 'roodAanEenKant', 'groen']
