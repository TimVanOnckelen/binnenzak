/*
 * Maat van de boom in millimeter (#159, docs/specs/weergaven.md §6.1).
 *
 * Puur en zonder DOM: jsdom heeft geen opmaak, dus de eis 'een plan met 6 onderdelen met elk 3
 * subonderdelen past op een staand A4' wordt hier bewezen met dezelfde getallen die de CSS
 * gebruikt (BoomView zet ze als eigenschappen op de boom). Een schatting dus, met ruime marge:
 * titels worden woord voor woord afgebroken met een brede gemiddelde tekenbreedte.
 */
import { pageSizeMm } from '../model'
import type { PageOrientation, PageSize } from '../types'
import type { ViewModel } from './model'

/** Hoofdonderdelen naast elkaar; daarna een volgende rij (spec §6.1). */
export const BOOM_MAX_KOLOMMEN = 6
/**
 * Minimumbreedte van een hoofdonderdeel op scherm, in px (met de kolomspatie). Passen de kolommen
 * niet met deze breedte naast elkaar, dan toont de boom zich verticaal (BoomView). Op papier geldt
 * dit niet: daar zijn de dozen van de A4-maat bewust smaller.
 */
export const BOOM_MIN_KOLOM_PX = 170
/** Tekst van 13 px = 9,75 pt: boven de ondergrens van 9 pt (spec §6.1). */
export const BOOM_TEKST_PT = 9.75
const PT_MM = 25.4 / 72
export const BOOM_REGELHOOGTE = 1.3
export const BOOM_MARGE_MM = 8
export const BOOM_KOLOMSPATIE_MM = 2
export const BOOM_DOOS_PADDING_MM = 1.5
/** Rand en kleurstrook boven en onder de tekst van een doos. */
export const BOOM_DOOS_RAND_MM = 1.6
export const BOOM_NIVEAUSPATIE_MM = 5
export const BOOM_SUBSPATIE_MM = 2.5
/** Hoogte van het kind (foto of naam) bovenaan, met de verbindingslijn eronder. */
export const BOOM_KIND_MM = 20
/** Gemiddelde tekenbreedte als deel van de lettergrootte, bewust ruim. */
const TEKENBREEDTE = 0.6

const tekstMm = BOOM_TEKST_PT * PT_MM

export interface BoomMaat {
  kolommen: number
  rijen: number
  breedte: number
  hoogte: number
}

function regels(titel: string, tekens: number): number {
  const woorden = titel.split(/\s+/).filter(Boolean)
  let n = 1
  let lengte = 0
  for (const w of woorden) {
    // Een te lang woord breekt (overflow-wrap) over meerdere regels.
    const delen = Math.max(1, Math.ceil(w.length / tekens))
    if (lengte > 0 && lengte + 1 + w.length <= tekens) lengte += 1 + w.length
    else {
      if (lengte > 0) n++
      n += delen - 1
      lengte = w.length - (delen - 1) * tekens
    }
  }
  return n
}

const doosHoogte = (titel: string, breedteMm: number): number => {
  const tekens = Math.max(1, Math.floor((breedteMm - 2 * BOOM_DOOS_PADDING_MM) / (tekstMm * TEKENBREEDTE)))
  return regels(titel, tekens) * tekstMm * BOOM_REGELHOOGTE + 2 * BOOM_DOOS_PADDING_MM + BOOM_DOOS_RAND_MM
}

/** De maat van de boom op het gekozen blad, zoals ze op papier komt (zonder verder te schalen). */
export function boomMaat(model: ViewModel, size: PageSize, orientation: PageOrientation): BoomMaat {
  const blad = pageSizeMm(size, orientation)
  const binnen = blad.w - 2 * BOOM_MARGE_MM
  const n = model.nodes.length
  const kolommen = Math.max(1, Math.min(n, BOOM_MAX_KOLOMMEN))
  const kolomBreedte = (binnen - (kolommen - 1) * BOOM_KOLOMSPATIE_MM) / kolommen
  // Een subonderdeel is smaller dan zijn hoofdonderdeel: het springt in.
  const subBreedte = kolomBreedte - 2 * BOOM_SUBSPATIE_MM
  let hoogte = BOOM_KIND_MM
  const rijen = Math.ceil(n / kolommen)
  for (let r = 0; r < rijen; r++) {
    let rijHoogte = 0
    for (const node of model.nodes.slice(r * kolommen, (r + 1) * kolommen)) {
      let h = doosHoogte(node.title, kolomBreedte)
      for (const c of node.children) h += BOOM_SUBSPATIE_MM + doosHoogte(c.title, subBreedte)
      rijHoogte = Math.max(rijHoogte, h)
    }
    hoogte += BOOM_NIVEAUSPATIE_MM + rijHoogte
  }
  return { kolommen, rijen, breedte: n === 0 ? binnen : kolommen * kolomBreedte + (kolommen - 1) * BOOM_KOLOMSPATIE_MM, hoogte }
}
