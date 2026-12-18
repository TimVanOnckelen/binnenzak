/*
 * De dossier-PDF van Signaleringsplan (#184, spec signaleringsplan.md §5.3 en §6.4, pdf-export.md).
 *
 * Het plan staat als leesversie op de pagina's: de fasen onder elkaar, met vectortekst (Helvetica,
 * WinAnsi, geen afbeelding voor tekst) en een voettekst met datum, versie, auteurs (B-57) en "Pagina n van N".
 * Elke fase heeft een tekstuele fasenaam met de naam van de toon: de betekenis hangt nooit van kleur af
 * (WCAG 1.4.1). Puur: geen DOM-meting, geen opslag, geen netwerk (ADR-0001). De documenteigenschappen
 * bevatten alleen vaste tekst, nooit een naam of een e-mailadres (ADR-0003 punt 9).
 *
 * Waarom geen eigen bord-indeling: de PDF loopt over meerdere pagina's als het plan niet op één past,
 * en een leesversie is daar de veilige keuze (spec §6.3). Het bord als PDF volgt later.
 */
import {
  buildDossierPdfPages,
  contentArea,
  editAuthors,
  wrapText,
  type DossierInfo,
  type Op,
  type PageOrientation,
  type PageSize,
} from '@binnenzak/export'
import { sanitizeHtml } from '@binnenzak/richtext'
import { t } from '../i18n'
import { historyOf, summaryOf } from '../collab'
import { toonNaam } from '../edit/toonTeksten'
import { LIJSTEN, type Contact, type Fase, type Lijst, type SignaleringsplanPayload, type Toon } from '../format/types'
import type { PlanMeta } from '../format/signaleringsplan'
import { LETTER } from '../afdruk/papier'

export interface PdfInstelling {
  papier: PageSize
  richting: PageOrientation
  /** Dossier-PDF: standaard aan (spec §5.3); nooit bewaard. */
  achternaam: boolean
  /** `kop.opgesteldDoor` is vrije tekst: dit vinkje toont of verbergt ze als geheel, niet alleen een achternaam. */
  opgesteldDoor: boolean
  contactgegevens: boolean
}

/** De standaard van de dossier-PDF: volledig, zonder foto (spec §5.3). */
export const STANDAARD_PDF: PdfInstelling = { papier: 'A4', richting: 'landscape', achternaam: true, opgesteldDoor: true, contactgegevens: true }

const MM: Record<PageSize, { w: number; h: number }> = { A4: { w: 210, h: 297 }, A3: { w: 297, h: 420 } }
export const pdfPapier = (papier: PageSize, richting: PageOrientation): { w: number; h: number } => {
  const { w, h } = MM[papier]
  return richting === 'landscape' ? { w: h, h: w } : { w, h }
}

const INK = [0.12, 0.12, 0.2] as const
const MUTED = [0.25, 0.25, 0.3] as const
/** Alleen versiering naast de fasenaam; de betekenis staat in woorden. */
const TOON_RGB: Record<Toon, readonly [number, number, number]> = {
  groen: [0.2, 0.6, 0.3],
  oranje: [0.9, 0.55, 0.1],
  rood: [0.8, 0.15, 0.15],
  blauw: [0.2, 0.4, 0.8],
  paars: [0.5, 0.3, 0.7],
  grijs: [0.5, 0.5, 0.55],
}
const LINE = 1.3
const INDENT = 14

const LIJST_KOP: Record<Lijst, () => string> = {
  signalen: () => t('afdruk.lijst.signalen'),
  doen: () => t('afdruk.lijst.doen'),
  nietDoen: () => t('afdruk.lijst.nietDoen'),
  triggers: () => t('afdruk.lijst.triggers'),
}

/** "1 · Rustig (Groen)": de naam én de toon in woorden; heet de fase zoals haar toon, dan alleen die. */
export function faseTitel(nummer: number, fase: Fase): string {
  const toon = toonNaam(fase.toon)
  const naam = fase.naam.trim()
  return `${nummer} \u00b7 ${naam && naam.toLowerCase() !== toon.toLowerCase() ? `${naam} (${toon})` : toon}`
}

/** Een datum `JJJJ-MM-DD` als lokale datum; iets anders (of ontbrekend) geeft niets. */
function datumTekst(waarde: string | null | undefined): string {
  if (!waarde || !/^\d{4}-\d{2}-\d{2}$/.test(waarde)) return ''
  const d = new Date(`${waarde}T12:00:00`)
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('nl-BE', { dateStyle: 'long' }).format(d)
}

/** De tekst van een item als losse regels: opsommingstekens worden "• ", het opmaaktekens (vet, schuin) valt weg. */
export function itemRegels(html: string): { tekst: string; opsomming: boolean }[] {
  const doc = new DOMParser().parseFromString(`<body>${sanitizeHtml(html, 'beperkt')}</body>`, 'text/html')
  const uit: { tekst: string; opsomming: boolean }[] = []
  const tekstVan = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? ''
    if (n.nodeName === 'BR') return '\n'
    return [...n.childNodes].map(tekstVan).join('')
  }
  const voeg = (tekst: string, opsomming: boolean) => {
    tekst.split('\n').forEach((r, i) => {
      const schoon = r.replace(/\s+/g, ' ').trim()
      if (schoon) uit.push({ tekst: schoon, opsomming: opsomming && i === 0 })
    })
  }
  const loop = (n: Node, opsomming: boolean) => {
    for (const k of n.childNodes) {
      if (k.nodeName === 'UL') loop(k, true)
      else if (k.nodeName === 'LI') voeg(tekstVan(k), opsomming)
      else voeg(tekstVan(k), false)
    }
  }
  loop(doc.body, false)
  return uit
}

/** Het plan als pagina's met tekenbewerkingen; de voettekst komt erbij in `buildDossierPdfPages`. */
export function planPaginas(plan: SignaleringsplanPayload, instelling: PdfInstelling, info: DossierInfo): Op[][] {
  const mm = pdfPapier(instelling.papier, instelling.richting)
  const area = contentArea(mm, info, 'pdf.kopSignaleringsplan')
  const { standaard: maat, fasekop, plankop } = LETTER[instelling.papier]
  const paginas: Op[][] = [[]]
  let y = area.y
  let id = 0
  const bodem = area.y + area.h
  const ops = () => paginas[paginas.length - 1]
  const nieuwePagina = () => {
    paginas.push([])
    y = area.y
  }
  /** Zorgt dat `hoogte` nog past; anders een nieuwe pagina (behalve bovenaan een lege pagina). */
  const plaats = (hoogte: number) => {
    if (y + hoogte > bodem && y > area.y) nieuwePagina()
  }
  const lijnen = (tekst: string, size: number, breedte: number, bold: boolean) => wrapText(tekst, size, breedte, bold)

  /** Eén alinea: elke regel een tekstbewerking met hetzelfde structuurelement. */
  const alinea = (tekst: string, opts: { size: number; bold?: boolean; rol: 'H1' | 'H2' | 'H3' | 'P'; inspringen?: number; opsomming?: boolean; zonderBolletje?: boolean; kleur?: readonly [number, number, number]; keep?: number }) => {
    const x = area.x + (opts.inspringen ?? 0) + (opts.opsomming ? INDENT : 0)
    const regels = lijnen(tekst, opts.size, area.w - (x - area.x), opts.bold === true)
    const hoogte = opts.size * LINE
    plaats(hoogte * Math.min(regels.length, 2) + (opts.keep ?? 0))
    const tag = { role: opts.rol, id: id++ }
    regels.forEach((r, i) => {
      if (y + hoogte > bodem) nieuwePagina()
      if (opts.opsomming && !opts.zonderBolletje && i === 0) ops().push({ k: 'text', x: x - INDENT, y: y + opts.size, text: '\u2022', size: opts.size, color: INK })
      ops().push({ k: 'text', x, y: y + opts.size, text: r, size: opts.size, bold: opts.bold, color: opts.kleur ?? INK, tag })
      y += hoogte
    })
  }
  const ruimte = (pt: number) => {
    y += pt
  }

  const { kop } = plan
  const naam = `${kop.voornaam || t('app.naamloos')}${instelling.achternaam && kop.achternaam ? ` ${kop.achternaam}` : ''}`
  alinea(naam, { size: plankop, bold: true, rol: 'H1' })
  const gegevens = [
    datumTekst(kop.opgesteldOp) && t('afdruk.opgesteldOp', { datum: datumTekst(kop.opgesteldOp) }),
    datumTekst(kop.evaluatieOp) && t('afdruk.evaluatieOp', { datum: datumTekst(kop.evaluatieOp) }),
    instelling.opgesteldDoor && kop.opgesteldDoor && t('afdruk.opgesteldDoor', { naam: kop.opgesteldDoor }),
  ]
    .filter(Boolean)
    .join(' \u00b7 ')
  if (gegevens) alinea(gegevens, { size: maat, rol: 'P', kleur: MUTED })
  ruimte(maat)

  plan.fasen.forEach((fase: Fase, i) => {
    const titel = faseTitel(i + 1, fase)
    plaats(fasekop * LINE * 2 + maat * LINE * 2)
    // Een staafje in de kleur van de toon is versiering (Artifact); de naam en de toon staan als tekst.
    ops().push({ k: 'rect', x: area.x, y, w: 4, h: fasekop * LINE, fill: TOON_RGB[fase.toon] })
    alinea(titel, { size: fasekop, bold: true, rol: 'H2', inspringen: 10 })
    if (fase.omschrijving) alinea(fase.omschrijving, { size: maat, rol: 'P', inspringen: 10, kleur: MUTED })
    ruimte(maat * 0.3)
    for (const lijst of LIJSTEN) {
      const items = fase[lijst]
      if (items.length === 0) continue
      alinea(LIJST_KOP[lijst](), { size: maat, bold: true, rol: 'H3', inspringen: 10, keep: maat * LINE })
      for (const item of items) {
        const regels = itemRegels(item.html)
        // Eén bolletje per item; verdere regels van hetzelfde item springen in zonder bolletje,
        // zodat de grens tussen items zichtbaar blijft. Opsommingsregels krijgen wel een eigen bolletje.
        // Een echte opsomming krijgt een eigen bolletje, een stap dieper als het item eerst gewone tekst heeft.
        const diep = !regels[0]?.opsomming
        regels.forEach((r, i) =>
          alinea(r.tekst, { size: maat, rol: 'P', inspringen: 10 + (diep && r.opsomming ? INDENT : 0), opsomming: true, zonderBolletje: i > 0 && !r.opsomming }),
        )
      }
      ruimte(maat * 0.3)
    }
    const contacten = plan.contacten.filter((c: Contact) => c.faseIds.includes(fase.id))
    if (contacten.length > 0) {
      alinea(t('afdruk.contacten'), { size: maat, bold: true, rol: 'H3', inspringen: 10, keep: maat * LINE })
      for (const c of contacten) {
        const deel = [c.rol, instelling.contactgegevens ? c.naam : undefined].filter(Boolean).join(', ')
        const tel = instelling.contactgegevens && c.telefoon ? ` ${c.telefoon}` : ''
        const wanneer = c.wanneer ? ` (${c.wanneer})` : ''
        alinea(`${deel}${tel}${wanneer}`, { size: maat, rol: 'P', inspringen: 10, opsomming: true })
      }
    }
    ruimte(maat * 1.2)
  })
  return paginas
}

export interface MaakPdfInvoer {
  plan: SignaleringsplanPayload
  meta: PlanMeta
  instelling: PdfInstelling
  now?: Date
}

export interface PlanPdf {
  bytes: Uint8Array
  /** Tekens die de PDF niet kan tonen en door een gelijkende letter verving (spec pdf-export.md §4). */
  replaced: string[]
  paginas: number
}

/** De naam van de dossier-PDF: met de voornaam, behalve in `shared` of bij een versleutelde herkomst (spec §5.1, §5.4). */
export function pdfBestandsnaam(voornaam: string, neutraal: boolean): string {
  const schoon = voornaam.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '')
  return neutraal || !schoon ? 'signaleringsplan.pdf' : `${schoon}-signaleringsplan.pdf`
}

export function maakPlanPdf({ plan, meta, instelling, now = new Date() }: MaakPdfInvoer): PlanPdf {
  const { kop } = plan
  const bijgewerkt = meta.envelope.updatedAt
  const updated = new Date(typeof bijgewerkt === 'string' ? bijgewerkt : NaN)
  const info: DossierInfo = {
    name: `${kop.voornaam || t('app.naamloos')}${instelling.achternaam && kop.achternaam ? ` ${kop.achternaam}` : ''}`,
    created: now,
    version: Number.isFinite(updated.getTime()) ? updated : now,
    authors: editAuthors(historyOf(meta), summaryOf('bewerkt')),
  }
  const paginas = planPaginas(plan, instelling, info)
  const { bytes, replaced } = buildDossierPdfPages(pdfPapier(instelling.papier, instelling.richting), paginas, info, {
    headKey: 'pdf.kopSignaleringsplan',
    title: t('pdf.documenttitel'),
    subject: '',
    creator: 'binnenzak Signaleringsplan',
  })
  return { bytes, replaced, paginas: paginas.length }
}
