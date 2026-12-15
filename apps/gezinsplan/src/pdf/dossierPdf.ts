import { formatDate, formatTime, t } from '../i18n'
import { buildPdf, type Op } from './pdfWriter'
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
  /** Naam in de voettekst en de titel. Mag leeg zijn. */
  name: string
  created: Date
  /** Laatste wijziging van het plan: de "versie" van het dossierstuk. */
  version: Date
  authors: string[]
}

/** Benaderde breedte in Helvetica, genoeg om af te kappen en rechts uit te lijnen. */
const approxWidth = (s: string, size: number) => s.length * size * 0.52

function fit(s: string, size: number, width: number): string {
  if (approxWidth(s, size) <= width) return s
  const keep = Math.max(1, Math.floor(width / (size * 0.52)) - 1)
  return s.slice(0, keep) + '…'
}

const stamp = (d: Date) => ({ datum: formatDate(d), tijd: formatTime(d) })

export function authorsLine(authors: string[]): string {
  const clean = [...new Set(authors.map((a) => a.trim()).filter(Boolean))]
  if (clean.length === 0) return t('pdf.geenAuteur')
  const shown = clean.slice(0, MAX_AUTHORS).join(', ')
  return t('pdf.auteurs', { namen: clean.length > MAX_AUTHORS ? `${shown}, …` : shown })
}

export function footerOps(pageW: number, pageH: number, info: DossierInfo, nr: number, total: number): Op[] {
  const gray = [0.25, 0.25, 0.3] as const
  const left = MARGIN
  const width = pageW - 2 * MARGIN
  const top = pageH - MARGIN - FOOTER_H + 6
  const pageLabel = t('pdf.pagina', { n: nr, totaal: total })
  const head = fit(t('pdf.kop', { naam: info.name || t('preview.naam') }), FOOTER_SIZE, width - approxWidth(pageLabel, FOOTER_SIZE) - 12)
  const made = t('pdf.gemaakt', stamp(info.created))
  const version = t('pdf.versie', stamp(info.version))
  const lines = [fit(`${made} · ${version}`, FOOTER_SIZE, width), fit(authorsLine(info.authors), FOOTER_SIZE, width)]
  const ops: Op[] = [
    { k: 'line', x1: left, y1: top, x2: left + width, y2: top, color: [0.6, 0.6, 0.65], width: 0.5 },
    { k: 'text', x: left, y: top + 11, text: head, size: FOOTER_SIZE, bold: true, color: gray },
    { k: 'text', x: left + width - approxWidth(pageLabel, FOOTER_SIZE), y: top + 11, text: pageLabel, size: FOOTER_SIZE, color: gray },
  ]
  lines.forEach((text, i) => ops.push({ k: 'text', x: left, y: top + 22 + i * 11, text, size: FOOTER_SIZE, color: gray }))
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

export function buildDossierPdf(pageMm: { w: number; h: number }, sheet: Op[], info: DossierInfo): Uint8Array {
  const { pageW, pageH } = sheetArea(pageMm)
  const title = t('pdf.titel', { naam: info.name || t('preview.naam') })
  return buildPdf({
    title,
    author: [...new Set(info.authors.map((a) => a.trim()).filter(Boolean))].join(', '),
    subject: t('pdf.onderwerp'),
    creator: 'binnenzak Gezinsplan',
    created: info.created,
    lang: 'nl-BE',
    pages: [{ width: pageW, height: pageH, ops: [...sheet, ...footerOps(pageW, pageH, info, 1, 1)] }],
  })
}
