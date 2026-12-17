/*
 * Generieke bouwstenen voor een drieweg-samenvoeging per stabiele id (ADR-0003 punt 3, ADR-0006,
 * #176). Geen kennis van een app: Signaleringsplan gebruikt ze nu, Gezinsplan en de Netwerkkaart
 * later (B-61: geen gekopieerde code tussen apps). De regels A1 tot A4 en V1 tot V3 staan in
 * docs/specs/signaleringsplan.md §4.2.
 *
 * Puur: geen DOM, geen opslag, geen netwerk, geen log. Waarom zo streng: de waarden die hier
 * passeren, zijn inhoud van een plan (ADR-0001).
 *
 * Waarom een apart bestand en niet collaboration.ts: dat gaat over `history` en `comments` van de
 * envelop; dit gaat over de payload.
 *
 * Prototype-vervuiling (bestandsformaat.md §8 punt 4, signaleringsplan.md §10 punt 5): ids komen
 * uit een onbetrouwbaar bestand. Daarom alleen `Map` en `Set` per id, nooit een object met ids als
 * sleutels, en geen Object.assign of eigen deep-merge.
 */

/** Markeert "er is geen gemeenschappelijke basis" (A4). Een symbool, zodat geen enkele waarde uit een bestand ermee kan samenvallen. */
export const GEEN_BASIS: unique symbol = Symbol('geen-basis')
export type Basis<T> = T | typeof GEEN_BASIS

/** Welke kant de uitkomst bepaalde: niemand wijzigde (`geen`), één kant (A1), of beide hetzelfde (A2). */
export type Kant = 'geen' | 'mijn' | 'ander' | 'beide'

/**
 * Een keuze van de gebruiker voor een conflict: `mijn`/`ander` voor een waarde, een plaats of een
 * volgorde; `behouden`/`weglaten` voor het bestaan van een onderdeel (F3, A4).
 */
export type Keuze = 'mijn' | 'ander' | 'behouden' | 'weglaten'

export type ScalarUitkomst<T> = { conflict: false; waarde: T; kant: Kant } | { conflict: true; mijn: T; ander: T }

/**
 * Eén waarde drieweg samenvoegen (A1 tot A4). Nooit "de recentste wint": er is geen tijdstempel
 * per veld, en ADR-0006 laat bij een conflict de gebruiker kiezen.
 * `undefined` of `null` ("geen waarde") is een gewone waarde: wie een veld leegmaakt, wijzigt het.
 */
export function mergeScalar<T>(basis: Basis<T>, mijn: T, ander: T, eq: (a: T, b: T) => boolean = Object.is): ScalarUitkomst<T> {
  if (eq(mijn, ander)) {
    const ongewijzigd = basis !== GEEN_BASIS && eq(basis as T, mijn)
    return { conflict: false, waarde: mijn, kant: ongewijzigd ? 'geen' : 'beide' }
  }
  if (basis === GEEN_BASIS) return { conflict: true, mijn, ander }
  if (eq(basis, mijn)) return { conflict: false, waarde: ander, kant: 'ander' }
  if (eq(basis, ander)) return { conflict: false, waarde: mijn, kant: 'mijn' }
  return { conflict: true, mijn, ander }
}

/** Eerste voorkomen van elke id, in volgorde. Defensief: een geldige invoer heeft geen dubbels. */
const uniek = (ids: readonly string[]): string[] => [...new Set(ids)]

const gelijk = (x: readonly string[], y: readonly string[]) => x.length === y.length && x.every((v, i) => v === y[i])

/**
 * Een verzameling ids per element drieweg samenvoegen: toegevoegd aan één kant → erbij,
 * weggehaald aan één kant → weg. Nooit een conflict (spec §4.2 `contact.faseIds`).
 * Zonder basis is er niets om weg te halen: dan de unie. Waarom geen conflict zonder basis: de
 * spec belooft "nooit een conflict", en een extra verwijzing is onschuldig (C3 ruimt verweesde op).
 * Volgorde: wijzigde maar één kant de lijst, dan die lijst zoals ze is (zo is samenvoegen met een
 * ongewijzigde kant de identiteit). Anders die van mijn, daarna wat alleen ander heeft.
 */
export function mergeIdSet(basis: readonly string[] | null, mijn: readonly string[], ander: readonly string[]): string[] {
  if (basis !== null && gelijk(uniek(basis), uniek(mijn))) return uniek(ander)
  if (basis !== null && gelijk(uniek(basis), uniek(ander))) return uniek(mijn)
  const b = new Set(basis ?? [])
  const m = new Set(mijn)
  const a = new Set(ander)
  const blijft = (id: string) => (m.has(id) && a.has(id)) || !b.has(id)
  return uniek([...mijn, ...ander]).filter(blijft)
}

export type VolgordeUitkomst = { conflict: false; volgorde: string[]; kant: Kant } | { conflict: true; mijn: string[]; ander: string[] }

/**
 * De volgorde van één lijst drieweg samenvoegen (V1 tot V3).
 *
 * - `resultaat`: welke ids in de samengevoegde lijst moeten staan. Dat beslist de oproeper (het
 *   bestaan, F1 tot F3, en de plaats). Wat er niet in staat, komt er niet in; wat erin staat,
 *   ontbreekt nooit.
 * - **Ruggengraat:** de ids die in de basis én aan beide kanten in deze lijst staan. Alleen hun
 *   onderlinge volgorde telt voor V1 en V2. Dat de ruggengraat niet afhangt van `resultaat`, is
 *   bewust: zo hangt de vraag "is er een volgordeconflict" niet af van keuzes voor andere
 *   conflicten, en blijft de lijst conflicten vast tijdens het kiezen.
 * - **V1:** alleen één kant wijzigde de onderlinge volgorde → die volgorde. **V2:** beide verschillend
 *   (of zonder basis een verschil, A4) → conflict, met voor elke keuze de volledige volgorde.
 * - **V3:** de rest (nieuw, verplaatst uit een andere lijst, of behouden na een keuze) komt direct
 *   na het dichtstbijzijnde vorige onderdeel in haar eigen versie dat al in de lijst staat, of
 *   vooraan. Eerst die van mijn, dan die van ander; komen er aan beide kanten onderdelen na
 *   hetzelfde anker, dan staan die van mijn eerst (zoals mergeComments, spec §11.3 punt 3).
 */
export function mergeOrder(
  basis: readonly string[] | null,
  mijn: readonly string[],
  ander: readonly string[],
  resultaat: ReadonlySet<string>,
): VolgordeUitkomst {
  const inBasis = new Set(basis ?? [])
  const inMijn = new Set(mijn)
  const inAnder = new Set(ander)
  const ruggengraat = (id: string) => inMijn.has(id) && inAnder.has(id) && (basis === null || inBasis.has(id))

  const mijnSeq = uniek(mijn).filter(ruggengraat)
  const anderSeq = uniek(ander).filter(ruggengraat)
  const basisSeq = uniek(basis ?? []).filter(ruggengraat)

  const vul = (rug: string[]) => vulAan(rug, uniek(mijn), uniek(ander), resultaat)

  if (gelijk(mijnSeq, anderSeq)) {
    const kant: Kant = basis !== null && gelijk(basisSeq, mijnSeq) ? 'geen' : 'beide'
    return { conflict: false, volgorde: vul(mijnSeq), kant }
  }
  if (basis !== null && gelijk(basisSeq, mijnSeq)) return { conflict: false, volgorde: vul(anderSeq), kant: 'ander' }
  if (basis !== null && gelijk(basisSeq, anderSeq)) return { conflict: false, volgorde: vul(mijnSeq), kant: 'mijn' }
  return { conflict: true, mijn: vul(mijnSeq), ander: vul(anderSeq) }
}

/** V3: de ids van `resultaat` die niet in de ruggengraat zitten, op hun plaats zetten. */
function vulAan(rug: readonly string[], mijn: readonly string[], ander: readonly string[], resultaat: ReadonlySet<string>): string[] {
  const lijst = rug.filter((id) => resultaat.has(id))
  const geplaatst = new Set(lijst)
  // Welke kant een nieuw onderdeel plaatste, om "mijn eerst" na hetzelfde anker te bewaren.
  const nieuwVan = new Map<string, 'mijn' | 'ander'>()

  const plaats = (versie: readonly string[], kant: 'mijn' | 'ander') => {
    versie.forEach((id, index) => {
      if (geplaatst.has(id) || !resultaat.has(id)) return
      // Het dichtstbijzijnde vorige onderdeel in deze versie dat al in de lijst staat.
      let anker: string | undefined
      for (let i = index - 1; i >= 0 && anker === undefined; i--) if (geplaatst.has(versie[i])) anker = versie[i]
      let pos = anker === undefined ? 0 : lijst.indexOf(anker) + 1
      // Na hetzelfde anker staan de nieuwe van de andere kant al: die van mijn blijven vooraan.
      while (pos < lijst.length && nieuwVan.has(lijst[pos]) && nieuwVan.get(lijst[pos]) !== kant) pos++
      lijst.splice(pos, 0, id)
      geplaatst.add(id)
      nieuwVan.set(id, kant)
    })
  }
  plaats(mijn, 'mijn')
  plaats(ander, 'ander')
  // Vangnet: iets uit `resultaat` dat in geen van beide versies staat, kan niet, maar mag nooit verdwijnen.
  for (const id of resultaat) if (!geplaatst.has(id)) lijst.push(id)
  return lijst
}
