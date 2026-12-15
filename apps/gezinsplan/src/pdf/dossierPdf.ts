import { formatDate, formatTime, t } from '../i18n'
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
const FOOTER_H = 34
const FOOTER_SIZE = 8
const MAX_AUTHORS = 4

export interface DossierInfo {
  /** Naam in de voettekst (alleen zichtbaar op het blad, niet in de metadata). Mag leeg zijn. */
  name: string
  created: Date
  /** Laatste wijziging van het plan: de "versie" van het dossierstuk. */
  version: Date
  authors: string[]
}

/** Breedte in Helvetica zoals de PDF-lezer ze tekent, om af te kappen en rechts uit te lijnen. */
const textWidth = (s: string, size: number, bold = false) => helveticaWidth(toWinAnsi(s), size, bold)

function fit(s: string, size: number, width: number, bold = false): string {
  if (textWidth(s, size, bold) <= width) return s
  const chars = [...s]
  while (chars.length > 1 && textWidth(chars.join('') + '…', size, bold) > width) chars.pop()
  return chars.join('') + '…'
}

const stamp = (d: Date) => ({ datum: formatDate(d), tijd: formatTime(d) })

export function authorsLine(authors: string[]): string {
  const clean = [...new Set(authors.map((a) => a.trim()).filter(Boolean))]
  if (clean.length === 0) return t('pdf.geenAuteur')
  const shown = clean.slice(0, MAX_AUTHORS).join(', ')
  return t('pdf.auteurs', { namen: clean.length > MAX_AUTHORS ? `${shown}, …` : shown })
}

/**
 * De voettekst. `firstId` is het eerste vrije structuur-id: de voettekst komt in de leesvolgorde na het blad.
 *
 * Waarom de dossiergegevens (kop, datum, versie, auteurs) als inhoud (P) getagd zijn en niet als Artifact:
 * ze zijn wat de PDF dossierwaardig maakt (B-02), dus een screenreadergebruiker moet ze ook horen. Het
 * paginanummer en de scheidingslijn zijn wel paginering of opmaak (Artifact).
 */
export function footerOps(pageW: number, pageH: number, info: DossierInfo, nr: number, total: number, firstId = 0): Op[] {
  const gray = [0.25, 0.25, 0.3] as const
  const left = MARGIN
  const width = pageW - 2 * MARGIN
  const top = pageH - MARGIN - FOOTER_H + 6
  const pageLabel = t('pdf.pagina', { n: nr, totaal: total })
  const labelW = textWidth(pageLabel, FOOTER_SIZE)
  const head = fit(t('pdf.kop', { naam: info.name || t('preview.naam') }), FOOTER_SIZE, width - labelW - 12, true)
  const made = t('pdf.gemaakt', stamp(info.created))
  const version = t('pdf.versie', stamp(info.version))
  const lines = [fit(`${made} · ${version}`, FOOTER_SIZE, width), fit(authorsLine(info.authors), FOOTER_SIZE, width)]
  const ops: Op[] = [
    { k: 'line', x1: left, y1: top, x2: left + width, y2: top, color: [0.6, 0.6, 0.65], width: 0.5 },
    { k: 'text', x: left, y: top + 11, text: head, size: FOOTER_SIZE, bold: true, color: gray, tag: { role: 'P', id: firstId } },
    { k: 'text', x: left + width - labelW, y: top + 11, text: pageLabel, size: FOOTER_SIZE, color: gray },
  ]
  lines.forEach((text, i) =>
    ops.push({ k: 'text', x: left, y: top + 22 + i * 11, text, size: FOOTER_SIZE, color: gray, tag: { role: 'P', id: firstId + 1 + i } }),
  )
  return ops
}

/** Waar het blad komt: het vlak boven de voettekst, binnen de marges. */
export function sheetArea(pageMm: { w: number; h: number }) {
  const w = pageMm.w * MM
  const h = pageMm.h * MM
  return { pageW: w, pageH: h, area: { x: MARGIN, y: MARGIN, w: w - 2 * MARGIN, h: h - 2 * MARGIN - FOOTER_H } }
}

export function dossierTransform(pageMm: { w: number; h: number }, sheetW: number, sheetH: number): Transform {
  return fitSheet(sheetArea(pageMm).area, sheetW, sheetH)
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
export function buildDossierPdf(pageMm: { w: number; h: number }, sheet: Op[], info: DossierInfo): { bytes: Uint8Array; replaced: string[] } {
  const { pageW, pageH } = sheetArea(pageMm)
  const firstFooterId = sheet.reduce((m, op) => ((op.k === 'text' || op.k === 'image') && op.tag ? Math.max(m, op.tag.id + 1) : m), 0)
  const pages: PdfPage[] = [{ width: pageW, height: pageH, ops: [...sheet, ...footerOps(pageW, pageH, info, 1, 1, firstFooterId)] }]
  const bytes = buildPdf({
    title: t('pdf.titel'),
    subject: t('pdf.onderwerp'),
    creator: 'binnenzak Gezinsplan',
    created: info.created,
    lang: 'nl-BE',
    pages,
  })
  return { bytes, replaced: replacedCharacters(pages) }
}
