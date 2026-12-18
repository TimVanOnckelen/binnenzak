import { exportFormatDate as formatDate, exportFormatTime as formatTime, exportT as t } from './exportTexts'
import { helveticaWidth } from './helvetica'
import { buildPdf, replacedCharacters, toWinAnsi, type Op, type PdfPage } from './pdfWriter'
import { fitSheet, type Transform } from './sheetToPdf'

/*
 * De PDF voor het officiële dossier (#28, B-02): het blad op de gekozen papiergrootte, met op elke
 * pagina een voettekst met datum, versie, auteur(s) en paginanummer. Alleen in het geheugen: geen
 * netwerk (ADR-0001). Een PDF is een bewuste export voor het dossier, geen kopie naast het bestand (ADR-0003).
 */

const MM = 72 / 25.4
const MARGIN = 8 * MM // dezelfde rand als @page bij het afdrukken
/** Minstens 9 pt: kleiner is voor veel lezers te klein in een dossierstuk (review #28). */
export const FOOTER_SIZE = 9
const LINE_H = 11.5
const MAX_AUTHORS = 4

export interface DossierInfo {
  /** Naam in de voettekst (alleen zichtbaar op het blad, niet in de metadata). Mag leeg zijn. */
  name: string
  created: Date
  /** Laatste wijziging van het plan: de "versie" van het dossierstuk. */
  version: Date
  authors: string[]
}

/** Breedte in Helvetica zoals de PDF-lezer ze tekent (AFM-breedtes), om af te breken en rechts uit te lijnen. */
export const textWidth = (s: string, size: number, bold = false) => helveticaWidth(toWinAnsi(s), size, bold)

function fit(s: string, size: number, width: number, bold = false): string {
  if (textWidth(s, size, bold) <= width) return s
  const chars = [...s]
  while (chars.length > 1 && textWidth(chars.join('') + '…', size, bold) > width) chars.pop()
  return chars.join('') + '…'
}

/** Breekt tekst op spaties af op `width`; een woord dat zelf te breed is, breekt per teken. Niets gaat verloren. */
export function wrapText(s: string, size: number, width: number, bold = false): string[] {
  const lines: string[] = []
  let cur = ''
  const flush = () => {
    if (cur) lines.push(cur)
    cur = ''
  }
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word
    if (textWidth(next, size, bold) <= width) {
      cur = next
      continue
    }
    flush()
    if (textWidth(word, size, bold) <= width) {
      cur = word
      continue
    }
    for (const ch of word) {
      if (cur && textWidth(cur + ch, size, bold) > width) flush()
      cur += ch
    }
  }
  flush()
  return lines.length ? lines : ['']
}

const stamp = (d: Date) => ({ datum: formatDate(d), tijd: formatTime(d) })

/**
 * Wie als auteur telt (voorstel, de PO beslist): wie het plan zelf bewerkte. Opmerkingen tellen niet:
 * geplaatst, opgelost, heropend en verwijderd staan wel in de geschiedenis, maar zijn geen auteurschap
 * van het plan. We kijken daarom alleen naar de regel "Plan bewerkt"; elk ander of onbekend type valt af.
 * Een waarde die op een e-mailadres lijkt, tellen we nooit mee (zie `cleanAuthors`).
 */
export function editAuthors(history: readonly { by: string | null; summary: string }[], editSummary: string): string[] {
  return history.filter((h) => h.summary === editSummary && h.by).map((h) => h.by as string)
}

/** Namen zonder dubbels en leeg; elke waarde met '@' (een e-mailadres) wordt geweigerd, geen privacygegeven in de PDF. */
export function cleanAuthors(authors: readonly string[]): string[] {
  const clean = authors.map((a) => a.trim()).filter((a) => a && !a.includes('@'))
  return [...new Set(clean)]
}

export function authorsLine(authors: string[]): string {
  const clean = cleanAuthors(authors)
  if (clean.length === 0) return t('pdf.geenAuteur')
  const shown = clean.slice(0, MAX_AUTHORS).join(', ')
  const rest = clean.length - MAX_AUTHORS
  if (rest <= 0) return t('pdf.auteurs', { namen: shown })
  return t('pdf.auteurs', { namen: `${shown} ${rest === 1 ? t('pdf.enEenAnder') : t('pdf.enAnderen', { n: rest })}` })
}

interface FooterLine {
  text: string
  bold?: boolean
  /** Structuurblok waartoe de regel hoort (0 = kop, 1 = datums, 2 = auteurs). */
  block: number
}

/** De regels van de voettekst, afgebroken op de breedte; samen met de hoogte die ze innemen. */
export function footerLayout(pageW: number, info: DossierInfo, nr = 1, total = 1, headKey = 'pdf.kop') {
  const width = pageW - 2 * MARGIN
  const pageLabel = t('pdf.pagina', { n: nr, totaal: total })
  const labelW = textWidth(pageLabel, FOOTER_SIZE)
  const lines: FooterLine[] = [
    { text: fit(t(headKey, { naam: info.name || t('pdf.naam') }), FOOTER_SIZE, width - labelW - 12, true), bold: true, block: 0 },
  ]
  const made = t('pdf.gemaakt', stamp(info.created))
  const version = t('pdf.versie', stamp(info.version))
  const dates = textWidth(`${made} · ${version}`, FOOTER_SIZE) <= width ? [`${made} · ${version}`] : [made, version]
  for (const d of dates) for (const text of wrapText(d, FOOTER_SIZE, width)) lines.push({ text, block: 1 })
  for (const text of wrapText(authorsLine(info.authors), FOOTER_SIZE, width)) lines.push({ text, block: 2 })
  return { lines, pageLabel, labelW, width, height: lines.length * LINE_H + 10 }
}

/**
 * De voettekst. `firstId` is het eerste vrije structuur-id: de voettekst komt in de leesvolgorde na het blad.
 *
 * Waarom de dossiergegevens (kop, datum, versie, auteurs) als inhoud (P) getagd zijn en niet als Artifact:
 * ze zijn wat de PDF dossierwaardig maakt (B-02), dus een screenreadergebruiker moet ze ook horen. Het
 * paginanummer en de scheidingslijn zijn wel paginering of opmaak (Artifact).
 */
export function footerOps(pageW: number, pageH: number, info: DossierInfo, nr: number, total: number, firstId = 0, headKey = 'pdf.kop'): Op[] {
  const gray = [0.25, 0.25, 0.3] as const
  const left = MARGIN
  const { lines, pageLabel, labelW, width, height } = footerLayout(pageW, info, nr, total, headKey)
  const top = pageH - MARGIN - height + 4
  const ops: Op[] = [{ k: 'line', x1: left, y1: top, x2: left + width, y2: top, color: [0.6, 0.6, 0.65], width: 0.5 }]
  lines.forEach((l, i) =>
    ops.push({ k: 'text', x: left, y: top + (i + 1) * LINE_H, text: l.text, size: FOOTER_SIZE, bold: l.bold, color: gray, tag: { role: 'P', id: firstId + l.block } }),
  )
  ops.push({ k: 'text', x: left + width - labelW, y: top + LINE_H, text: pageLabel, size: FOOTER_SIZE, color: gray })
  return ops
}

/** Waar het blad komt: het vlak boven de voettekst, binnen de marges. */
export function sheetArea(pageMm: { w: number; h: number }, info: DossierInfo, headKey = 'pdf.kop') {
  const w = pageMm.w * MM
  const h = pageMm.h * MM
  return { pageW: w, pageH: h, area: { x: MARGIN, y: MARGIN, w: w - 2 * MARGIN, h: h - 2 * MARGIN - footerLayout(w, info, 1, 1, headKey).height } }
}

export function dossierTransform(pageMm: { w: number; h: number }, sheetW: number, sheetH: number, info: DossierInfo): Transform {
  return fitSheet(sheetArea(pageMm, info).area, sheetW, sheetH)
}

/**
 * De PDF voor het dossier. `replaced` somt de tekens op die de PDF niet kan tonen en door een gelijkende
 * letter verving (zie `encodeWinAnsi`): de aanroeper moet de gebruiker daarvoor waarschuwen.
 *
 * Waarom geen namen in de documenteigenschappen (/Title, /Author): die metadata is onzichtbaar op het blad,
 * maar dossiersystemen, zoekindexen en mailvoorbeelden lezen ze wel. Een titel of auteur kan een
 * persoonsgegeven zijn, en zulke metadata mag alleen opt-in (ADR-0003 punt 9, B-22, website.md §10).
 * De naam van de cliënt en de auteurs staan alleen zichtbaar in de voettekst, waar de gebruiker ze ziet.
 */
export function buildDossierPdf(pageMm: { w: number; h: number }, sheet: Op[], rawInfo: DossierInfo): { bytes: Uint8Array; replaced: string[] } {
  return buildDossierPdfPages(pageMm, [sheet], rawInfo)
}

export interface DossierPdfOptions {
  /** Sleutel van de kop in de voettekst (standaard `pdf.kop`, "{naam} · Gezinsplan"). */
  headKey?: string
  /** Documenteigenschappen: altijd een vaste tekst, nooit inhoud (ADR-0003 punt 9). */
  title?: string
  subject?: string
  creator?: string
}

/** De vrije hoogte voor inhoud op een pagina, onder de marges en boven de voettekst (punten). */
export function contentArea(pageMm: { w: number; h: number }, info: DossierInfo, headKey = 'pdf.kop') {
  return sheetArea(pageMm, { ...info, authors: cleanAuthors(info.authors) }, headKey).area
}

/**
 * Zoals `buildDossierPdf`, voor een plan dat over meerdere pagina's loopt: elke pagina krijgt dezelfde
 * voettekst met "Pagina n van N". De structuur-id's van de voettekst zijn per pagina uniek, zodat de
 * leesvolgorde pagina na pagina loopt.
 */
export function buildDossierPdfPages(
  pageMm: { w: number; h: number },
  sheets: Op[][],
  rawInfo: DossierInfo,
  options: DossierPdfOptions = {},
): { bytes: Uint8Array; replaced: string[] } {
  const info = { ...rawInfo, authors: cleanAuthors(rawInfo.authors) }
  const headKey = options.headKey ?? 'pdf.kop'
  const { pageW, pageH } = sheetArea(pageMm, info, headKey)
  const firstFooterId = sheets.reduce((m0, sheet) => sheet.reduce((m, op) => ((op.k === 'text' || op.k === 'image') && op.tag ? Math.max(m, op.tag.id + 1) : m), m0), 0)
  const pages: PdfPage[] = sheets.map((sheet, i) => ({
    width: pageW,
    height: pageH,
    ops: [...sheet, ...footerOps(pageW, pageH, info, i + 1, sheets.length, firstFooterId + i * 3, headKey)],
  }))
  const bytes = buildPdf({
    title: options.title ?? t('pdf.titel'),
    subject: options.subject ?? t('pdf.onderwerp'),
    creator: options.creator ?? 'binnenzak Gezinsplan',
    created: info.created,
    lang: 'nl-BE',
    pages,
  })
  return { bytes, replaced: replacedCharacters(pages) }
}
