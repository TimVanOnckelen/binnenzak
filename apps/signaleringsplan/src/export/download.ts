/*
 * De ene downloadfunctie van Signaleringsplan (#188, ADR-0007 punt 3, spec §5.4).
 *
 * Elke klare download (Word, PDF) gaat door `downloadBlob`, en "Bewaren als bestand" (.binnenzak)
 * zet zijn bevestiging om via `claimDownload`. Waarom één plek: in de modus `shared` blijft een
 * download in de map Downloads staan, ook na afmelden, en de app kan hem niet wissen. De volgende
 * gebruiker van een gedeelde pc kan hem dan lezen. De waarschuwing van spec §5.4 moet daarom vóór
 * élke download komen, ook als een latere knop of een actie in een melding de download start.
 * Dit is het vangnet onder de UI, fail closed: zonder geldige bevestiging gooit de functie een fout
 * en maakt ze geen object-URL en geen anker.
 *
 * Een bevestiging is een ondoorzichtig object dat alleen `confirmDownload()` uitgeeft, en dat
 * precies één download toelaat. Waarom geen boolean: een `true` kan blijven hangen in state of
 * worden doorgegeven aan een tweede aanroep; dan laat één klik op "Toch downloaden" meerdere
 * downloads toe, terwijl spec §5.4 zegt dat de keuze niet onthouden wordt.
 * Geen cryptografie: de bevestiging beschermt niet tegen code in de pagina zelf (die kan alles),
 * alleen tegen een vergissing in onze eigen code.
 */
import { readBuildPolicy } from '../deviceMode'

declare const confirmationBrand: unique symbol
/** Eén keer "Toch downloaden" (spec §5.4). Alleen te maken met `confirmDownload()`. */
export interface DownloadConfirmation {
  readonly [confirmationBrand]: true
}

/** In `shared` zonder (geldige) bevestiging: geen download (fail closed). Bevat nooit inhoud. */
export class DownloadNotConfirmedError extends Error {
  constructor() {
    super('download-niet-bevestigd')
    this.name = 'DownloadNotConfirmedError'
  }
}

/*
 * Waarom een WeakSet: een bevestiging die nooit gebruikt wordt (Annuleren na de klik) verdwijnt
 * vanzelf met de garbage collector, en een zelfgemaakt object (`{}` met een cast) zit er nooit in.
 */
const open = new WeakSet<object>()

/** Roep dit alleen aan in de klik op "Toch downloaden" (of een gelijkwaardige bevestiging). */
export function confirmDownload(): DownloadConfirmation {
  const c = Object.freeze({}) as DownloadConfirmation
  open.add(c)
  return c
}

/**
 * Verbruikt de bevestiging: `true` de eerste keer voor een bevestiging uit `confirmDownload()`,
 * daarna altijd `false`. Ook `false` zonder bevestiging.
 */
export function claimDownload(confirmation: DownloadConfirmation | null | undefined): boolean {
  if (!confirmation || !open.has(confirmation)) return false
  open.delete(confirmation)
  return true
}

/*
 * Waarom ook de policy zelf lezen, naast de `shared` van de oproeper: vergeet een latere oproeper
 * `shared` mee te geven, dan geldt toch de modus van de build en de licentiemarkering in
 * sessionStorage. Strenger, nooit soepeler. Kan de policy niet gelezen worden, dan telt het als
 * `shared` (fail closed).
 */
function policyIsShared(): boolean {
  try {
    return readBuildPolicy().mode !== 'personal'
  } catch {
    return true
  }
}

/** Hoelang de object-URL na de klik geldig blijft; zie downloadBlob. */
export const DOWNLOAD_URL_LEVENSDUUR_MS = 30_000

export interface DownloadOptions {
  /** Modus `shared` (ADR-0007). Alleen strenger: de modus van de build geldt altijd ook. */
  shared?: boolean
  /** Uit `confirmDownload()`. In `shared` verplicht, en maar één keer bruikbaar. */
  confirmation?: DownloadConfirmation | null
}

/**
 * Biedt de blob als download aan, in de browser. Geen netwerk: een object-URL naar het geheugen.
 * In `shared` alleen met een bevestiging die nog niet gebruikt is; anders DownloadNotConfirmedError,
 * vóór er een object-URL of een anker bestaat.
 */
export function downloadBlob(blob: Blob, naam: string, opts: DownloadOptions = {}): void {
  // Altijd verbruiken, ook buiten `shared`: een bevestiging geldt voor deze ene download.
  const bevestigd = claimDownload(opts.confirmation)
  if ((opts.shared === true || policyIsShared()) && !bevestigd) throw new DownloadNotConfirmedError()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = naam
  a.rel = 'noopener'
  a.hidden = true
  // Firefox en Safari starten de download pas asynchroon na click(), en Firefox negeert een klik op een
  // anker buiten de DOM. Daarom kort in de DOM, en de object-URL pas na een ruime marge intrekken: te
  // vroeg intrekken geeft een lege of mislukte download. De blob blijft zo even langer in het geheugen;
  // dat is lokaal en verdwijnt bij het intrekken of bij het sluiten van het tabblad.
  document.body.append(a)
  try {
    a.click()
  } finally {
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LEVENSDUUR_MS)
  }
}
