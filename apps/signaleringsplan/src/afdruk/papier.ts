/*
 * Papier en lettergrootte van de afdruk (#182, spec signaleringsplan.md §6.2 en §6.3). Puur: geen
 * DOM, geen opslag. De instelling leeft alleen in het geheugen van het afdrukvenster (ADR-0007,
 * spec §5.4): ze komt nergens in het plan, in localStorage of in IndexedDB.
 */
import type { PageOrientation, PageSize } from '@binnenzak/export'
import type { View } from '../format/types'

export type Papier = PageSize
export type Richting = PageOrientation
export const PAPIEREN: readonly Papier[] = ['A4', 'A3']
export const RICHTINGEN: readonly Richting[] = ['landscape', 'portrait']

/** Lettergroottes in pt per papier (spec §6.3). `minimum` is een ondergrens: de app gaat er nooit onder. */
export const LETTER: Record<Papier, { standaard: number; minimum: number; fasekop: number; plankop: number; voet: number }> = {
  A4: { standaard: 12, minimum: 10, fasekop: 16, plankop: 20, voet: 9 },
  A3: { standaard: 16, minimum: 14, fasekop: 24, plankop: 28, voet: 9 },
}
/** "Groter lettertype" zet de standaard op 125 %; het minimum blijft (spec §6.3). */
export const GROTER_FACTOR = 1.25
export const STAP_PT = 0.5
/** Meer fasen dan dit passen niet als bord (spec §6.2). */
export const BORD_MAX_FASEN = 6

export interface AfdrukInstelling {
  papier: Papier
  richting: Richting
  groter: boolean
  /** De vinkjes van spec §5.3: standaard uit en nooit bewaard. Het vinkje "Foto tonen" komt met de foto in de editor (geen foto op het blad zolang de app er geen kan tonen, B-63). */
  achternaam: boolean
  contactgegevens: boolean
  /** Zwart-wit afdrukken: dezelfde stijl als `@media (monochrome)`, maar op verzoek. Nooit bewaard. */
  zwartWit?: boolean
}

export const STANDAARD_AFDRUK: AfdrukInstelling = {
  papier: 'A4',
  richting: 'landscape',
  groter: false,
  achternaam: false,
  contactgegevens: false,
  zwartWit: false,
}

export const startGrootte = (papier: Papier, groter: boolean): number => LETTER[papier].standaard * (groter ? GROTER_FACTOR : 1)

/** Van groot naar klein in stappen van een halve punt; de laatste is altijd het minimum. */
export function lettergroottes(papier: Papier, groter: boolean): number[] {
  const { minimum } = LETTER[papier]
  const lijst: number[] = []
  for (let pt = startGrootte(papier, groter); pt > minimum; pt -= STAP_PT) lijst.push(pt)
  lijst.push(minimum)
  return lijst
}

export type Modus = 'bord' | 'leesversie'
export type Melding = 'past-niet' | 'te-veel-fasen' | null
export interface AfdrukKeuze {
  modus: Modus
  pt: number
  /** Waarom het bord niet gebruikt wordt, als dat zo is en de gebruiker het niet zelf koos. */
  melding: Melding
}

/**
 * Kiest bord of leesversie en de lettergrootte. `past(pt)` meet of het bord bij die grootte op één blad
 * past. Past het niet bij het minimum, dan verkleint de app niet verder: de leesversie neemt het over
 * (spec §6.3, "een melding en een overloop in plaats van verdere verkleining").
 */
export function bepaalAfdruk(opts: {
  papier: Papier
  groter: boolean
  view: View | undefined
  aantalFasen: number
  past: (pt: number) => boolean
}): AfdrukKeuze {
  const start = startGrootte(opts.papier, opts.groter)
  if (opts.aantalFasen > BORD_MAX_FASEN) return { modus: 'leesversie', pt: start, melding: 'te-veel-fasen' }
  if (opts.view === 'leesversie') return { modus: 'leesversie', pt: start, melding: null }
  for (const pt of lettergroottes(opts.papier, opts.groter)) {
    if (opts.past(pt)) return { modus: 'bord', pt, melding: null }
  }
  return { modus: 'leesversie', pt: LETTER[opts.papier].minimum, melding: 'past-niet' }
}

/** Kolommen van het bord: 1 tot 3 fasen in één rij, 4 tot 6 in twee rijen van hoogstens drie (spec §6.2). */
export function bordKolommen(aantalFasen: number): 1 | 2 | 3 {
  if (aantalFasen <= 1) return 1
  if (aantalFasen === 2) return 2
  if (aantalFasen === 4) return 2
  return 3
}

/** De klasse voor de afmetingen van het blad, bv. `afdruk-A4-landscape` (app.css). Alleen vaste waarden. */
export const bladKlasse = (papier: Papier, richting: Richting): string =>
  `afdruk-${papier === 'A3' ? 'A3' : 'A4'}-${richting === 'portrait' ? 'portrait' : 'landscape'}`

/**
 * De regels voor het afdrukblad, als tekst voor een constructed stylesheet (geen `<style>`, de CSP blijft
 * strikt; zie @binnenzak/export pageRule). Het getal komt uit de lijst van `lettergroottes`, maar wordt
 * toch begrensd en afgerond: er komt nooit iets anders dan een getal in de tekst.
 */
export function afdrukRegelsCss(pt: number): string {
  const getal = Number.isFinite(pt) ? Math.min(40, Math.max(6, Math.round(pt * 2) / 2)) : 12
  return `.afdruk-blad { --afdruk-pt: ${getal}pt; } @page { @bottom-right { content: counter(page); font-size: 9pt; } }`
}

/** Zet de regels op het document tot de teruggegeven functie wordt aangeroepen; `zet` past de grootte aan. */
export function maakLetterBlad(doc: Document = document): { zet: (pt: number) => void; verwijder: () => void } {
  if (typeof CSSStyleSheet === 'undefined' || !('adoptedStyleSheets' in doc)) return { zet: () => {}, verwijder: () => {} }
  let sheet: CSSStyleSheet
  try {
    sheet = new CSSStyleSheet()
  } catch {
    return { zet: () => {}, verwijder: () => {} }
  }
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
  return {
    zet: (pt) => {
      try {
        sheet.replaceSync(afdrukRegelsCss(pt))
      } catch {
        /* geen ondersteuning voor margeblokken: de grootte blijft het belangrijkste, dus zonder ze opnieuw */
        try {
          sheet.replaceSync(afdrukRegelsCss(pt).split('@page')[0] ?? '')
        } catch {
          /* niets */
        }
      }
    },
    verwijder: () => {
      doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet)
    },
  }
}
