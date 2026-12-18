/*
 * Export van een Signaleringsplan naar Word (.docx), volledig in de browser (#192, ADR-0001). Het bestand
 * wordt in het geheugen opgebouwd en als Blob teruggegeven; er is geen netwerkcode. De bibliotheek `docx`
 * (MIT) wordt pas bij de eerste export geladen, zodat ze niet in de startbundel zit.
 *
 * Semantiek: de naam is kop 1, elke fase kop 2, elke lijst kop 3; de contactpersonen staan in een echte
 * tabel met een kopregel. De fasekleur is een extra: de fase staat altijd ook als woorden (naam van de
 * toon en vorm) in de kop (WCAG 1.4.1). De documenteigenschappen bevatten bewust geen naam.
 *
 * Dataminimalisatie (spec §5.3): de Word-export volgt dezelfde vinkjes als de pdf in hetzelfde paneel.
 * Een .docx is een klare kopie die het toestel verlaat (gemaild, gedeeld); ze mag nooit meer
 * persoonsgegevens bevatten dan de afdruk met dezelfde keuzes. Achternaam en naam/telefoon van
 * contactpersonen staan er dus alleen in na een uitdrukkelijk vinkje.
 */
import { sanitizeHtml } from '@binnenzak/richtext'
import { t } from '../i18n'
import { toonNaam, toonVorm } from '../edit/toonTeksten'
import type { AfdrukInstelling } from '../afdruk/papier'
import { LIJSTEN, type Contact, type Item, type Lijst, type SignaleringsplanPayload, type Toon } from '../format/types'

type Docx = typeof import('docx')

/** Alleen de vinkjes die bepalen welke persoonsgegevens erin komen; papier en lettergrootte gelden niet voor Word. */
export type DocxInstelling = Pick<AfdrukInstelling, 'achternaam' | 'contactgegevens'>

/** Kleur en vlak per toon, uit packages/ui/src/tokens.css (lichte variant, voldoende contrast op wit). */
const KLEUR: Record<Toon, { kleur: string; vlak: string }> = {
  groen: { kleur: '1E7B34', vlak: 'E7F4EA' },
  oranje: { kleur: 'B54708', vlak: 'FEF0E1' },
  rood: { kleur: 'B42318', vlak: 'FDE8E7' },
  blauw: { kleur: '1A3FA8', vlak: 'E8EEFC' },
  paars: { kleur: '6941C6', vlak: 'F1ECFD' },
  grijs: { kleur: '475467', vlak: 'EEF0F3' },
}

const LIJST_KOP: Record<Lijst, () => string> = {
  signalen: () => t('afdruk.lijst.signalen'),
  doen: () => t('afdruk.lijst.doen'),
  nietDoen: () => t('afdruk.lijst.nietDoen'),
  triggers: () => t('afdruk.lijst.triggers'),
}

function datumTekst(waarde: string | null | undefined): string {
  if (!waarde || !/^\d{4}-\d{2}-\d{2}$/.test(waarde)) return ''
  const d = new Date(`${waarde}T12:00:00`)
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('nl-BE', { dateStyle: 'long' }).format(d)
}

/** Een stuk tekst met opmaak, uit de subset van spec §3.3.1 (p, br, strong, em, ul, li). */
interface Stuk {
  tekst: string
  vet: boolean
  cursief: boolean
  breuk: boolean
}
interface Regel {
  stukken: Stuk[]
  opsomming: boolean
}

/** Zet item-HTML om naar regels. Eerst door de sanitizer, dan pas geparsed; nooit als HTML in het bestand. */
export function itemRegels(html: string): Regel[] {
  const doc = new DOMParser().parseFromString(`<body>${sanitizeHtml(html, 'beperkt')}</body>`, 'text/html')
  const regels: Regel[] = []
  let huidig: Regel | null = null
  const nieuw = (opsomming: boolean) => {
    huidig = { stukken: [], opsomming }
    regels.push(huidig)
  }
  const loop = (node: Node, vet: boolean, cursief: boolean, opsomming: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const tekst = (node.textContent ?? '').replace(/\s+/g, ' ')
      if (tekst.trim() === '' && !huidig) return
      if (!huidig) nieuw(opsomming)
      huidig!.stukken.push({ tekst, vet, cursief, breuk: false })
      return
    }
    if (!(node instanceof Element)) return
    const tag = node.tagName.toLowerCase()
    if (tag === 'br') {
      if (!huidig) nieuw(opsomming)
      huidig!.stukken.push({ tekst: '', vet, cursief, breuk: true })
      return
    }
    const blok = tag === 'p' || tag === 'li'
    if (blok) huidig = null
    const isLi = tag === 'li'
    for (const kind of node.childNodes) {
      loop(kind, vet || tag === 'strong', cursief || tag === 'em', opsomming || isLi)
    }
    if (blok) huidig = null
  }
  for (const kind of doc.body.childNodes) loop(kind, false, false, false)
  return regels
    .map((r) => ({ ...r, stukken: r.stukken.map((s, i) => (i === 0 ? { ...s, tekst: s.tekst.replace(/^\s+/, '') } : s)) }))
    .filter((r) => r.stukken.some((s) => s.breuk || s.tekst.trim() !== ''))
}

function itemParagrafen(d: Docx, item: Item) {
  return itemRegels(item.html).map(
    (regel) =>
      new d.Paragraph({
        bullet: regel.opsomming ? { level: 0 } : undefined,
        spacing: { after: 60 },
        children: regel.stukken.map((s) => new d.TextRun({ text: s.tekst, bold: s.vet, italics: s.cursief, break: s.breuk ? 1 : undefined })),
      }),
  )
}

function contactTabel(d: Docx, plan: SignaleringsplanPayload, gegevens: boolean) {
  const faseNaam = (c: Contact) =>
    c.faseIds
      .map((id) => plan.fasen.findIndex((f) => f.id === id))
      .filter((i) => i >= 0)
      .map((i) => plan.fasen[i]!.naam || toonNaam(plan.fasen[i]!.toon))
      .join(', ')
  // Zonder vinkje vallen de kolommen naam en telefoon helemaal weg, niet alleen hun inhoud: een lege
  // kolom 'Telefoon' nodigt uit om nummers achteraf in te vullen en zegt niets extra.
  const kolommen = [t('docx.contact.rol'), ...(gegevens ? [t('docx.contact.naam'), t('docx.contact.telefoon')] : []), t('docx.contact.wanneer'), t('docx.contact.fasen')]
  const cel = (tekst: string, kop = false) =>
    new d.TableCell({
      shading: kop ? { type: d.ShadingType.CLEAR, fill: 'EEF0F3', color: 'auto' } : undefined,
      children: [new d.Paragraph({ children: [new d.TextRun({ text: tekst, bold: kop })] })],
    })
  return new d.Table({
    width: { size: 100, type: d.WidthType.PERCENTAGE },
    rows: [
      new d.TableRow({ tableHeader: true, children: kolommen.map((k) => cel(k, true)) }),
      ...plan.contacten.map(
        (c) =>
          new d.TableRow({
            cantSplit: true,
            children: [cel(c.rol), ...(gegevens ? [cel(c.naam ?? ''), cel(c.telefoon ?? '')] : []), cel(c.wanneer ?? ''), cel(faseNaam(c))],
          }),
      ),
    ],
  })
}

/**
 * Bouwt het .docx-bestand. `docx` wordt hier lui geladen. `instelling` is bewust verplicht (geen
 * standaardwaarde): elke aanroeper moet expliciet kiezen, zodat niemand per ongeluk een volledige kopie maakt.
 */
export async function bouwDocx(plan: SignaleringsplanPayload, instelling: DocxInstelling): Promise<Blob> {
  const d = await import('docx')
  const { kop } = plan
  // `=== true`: alleen een uitdrukkelijk vinkje telt; een ontbrekende of rare waarde geeft het minimum.
  const metAchternaam = instelling.achternaam === true
  const metGegevens = instelling.contactgegevens === true
  const naam = [kop.voornaam || t('app.naamloos'), metAchternaam ? kop.achternaam : ''].filter(Boolean).join(' ')
  const opgesteld = datumTekst(kop.opgesteldOp)
  const evaluatie = datumTekst(kop.evaluatieOp)
  const gegevens = [
    opgesteld && t('afdruk.opgesteldOp', { datum: opgesteld }),
    evaluatie && t('afdruk.evaluatieOp', { datum: evaluatie }),
    kop.opgesteldDoor && t('afdruk.opgesteldDoor', { naam: kop.opgesteldDoor }),
  ].filter(Boolean) as string[]

  const kinderen: (InstanceType<Docx['Paragraph']> | InstanceType<Docx['Table']>)[] = [
    new d.Paragraph({ heading: d.HeadingLevel.HEADING_1, children: [new d.TextRun(naam)] }),
    ...gegevens.map((g) => new d.Paragraph({ children: [new d.TextRun(g)] })),
  ]

  plan.fasen.forEach((fase, i) => {
    const { kleur, vlak } = KLEUR[fase.toon]
    kinderen.push(
      new d.Paragraph({
        heading: d.HeadingLevel.HEADING_2,
        keepNext: true,
        spacing: { before: 360, after: 120 },
        shading: { type: d.ShadingType.CLEAR, fill: vlak, color: 'auto' },
        border: { left: { style: d.BorderStyle.SINGLE, size: 36, color: kleur, space: 6 } },
        // Kleur is nooit het enige: naam van de toon en de vorm staan er als tekst bij (WCAG 1.4.1).
        children: [
          new d.TextRun({ text: `${i + 1} · ${fase.naam || toonNaam(fase.toon)}`, color: kleur }),
          new d.TextRun({ text: ` (${toonNaam(fase.toon)}, ${toonVorm(fase.toon)})`, color: kleur }),
        ],
      }),
    )
    if (fase.omschrijving) kinderen.push(new d.Paragraph({ children: [new d.TextRun({ text: fase.omschrijving, italics: true })] }))
    for (const lijst of LIJSTEN) {
      if (fase[lijst].length === 0) continue
      kinderen.push(new d.Paragraph({ heading: d.HeadingLevel.HEADING_3, keepNext: true, children: [new d.TextRun(LIJST_KOP[lijst]())] }))
      for (const item of fase[lijst]) kinderen.push(...itemParagrafen(d, item))
    }
  })

  if (plan.contacten.length > 0) {
    kinderen.push(
      new d.Paragraph({ heading: d.HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 360, after: 120 }, children: [new d.TextRun(t('afdruk.contacten'))] }),
      contactTabel(d, plan, metGegevens),
    )
  }

  const document = new d.Document({
    // Geen naam en geen auteur in de eigenschappen: het bestand wordt gedeeld (ADR-0001).
    title: t('docx.titel'),
    creator: 'Signaleringsplan',
    styles: { default: { document: { run: { font: 'Calibri', size: 24, language: { value: 'nl-BE' } } } } },
    sections: [{ children: kinderen }],
  })
  return d.Packer.toBlob(document)
}

/** Download-bestandsnaam zonder naam van het kind (zoals bij .binnenzak: geen persoonsgegevens in een bestandsnaam). */
export const DOCX_BESTANDSNAAM = 'signaleringsplan.docx'

/** Hoelang de object-URL na de klik geldig blijft; zie downloadBlob. */
export const DOWNLOAD_URL_LEVENSDUUR_MS = 30_000

/** Biedt de blob als download aan, in de browser. Geen netwerk: een object-URL naar het geheugen. */
export function downloadBlob(blob: Blob, naam: string): void {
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
