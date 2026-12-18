// Teksten en datumnotatie voor de PDF (voettekst en documenteigenschappen). Het pakket levert zelf
// een Nederlandse (Vlaamse) catalogus mee, zodat het zonder app werkt en getest kan worden. Een app
// kan met `configureExportTexts` haar eigen vertaalfunctie aanreiken (bv. voor een andere taal).
// Geen netwerk: gewone objecten en Intl.

export type ExportParams = Record<string, string | number>

export const exportNlBE: Record<string, string> = {
  'pdf.naam': 'Naam',
  'pdf.kop': '{naam} \u00b7 Gezinsplan',
  'pdf.kopSignaleringsplan': '{naam} \u00b7 Signaleringsplan',
  'pdf.titel': 'Gezinsplan',
  'pdf.onderwerp': 'Gezinsplan voor het dossier',
  'pdf.pagina': 'Pagina {n} van {totaal}',
  'pdf.gemaakt': 'Gemaakt op {datum} om {tijd}',
  'pdf.versie': 'Versie van {datum} om {tijd}',
  'pdf.auteurs': 'Auteur(s): {namen}',
  'pdf.enEenAnder': 'en 1 andere',
  'pdf.enAnderen': 'en {n} anderen',
  'pdf.geenAuteur': 'Auteur(s): niet ingevuld',
}

export interface ExportTexts {
  t(key: string, params?: ExportParams): string
  formatDate(d: Date | number): string
  formatTime(d: Date | number): string
}

const LOCALE = 'nl-BE'

const defaults: ExportTexts = {
  t: (key, params) => {
    const tekst = exportNlBE[key] ?? key
    return params ? tekst.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : tekst
  },
  formatDate: (d) => new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d),
  formatTime: (d) => new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false }).format(d),
}

let active: ExportTexts = defaults

/** Laat de PDF de teksten en datumnotatie van de app gebruiken. De app moet de sleutels van `exportNlBE` kennen. */
export function configureExportTexts(texts: ExportTexts): void {
  active = texts
}

export const exportT = (key: string, params?: ExportParams) => active.t(key, params)
export const exportFormatDate = (d: Date | number) => active.formatDate(d)
export const exportFormatTime = (d: Date | number) => active.formatTime(d)
