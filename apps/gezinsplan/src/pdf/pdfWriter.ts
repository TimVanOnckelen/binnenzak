import { helveticaWidth } from './helvetica'

/*
 * Minimale PDF-schrijver voor de PDF-export (#28, B-02).
 *
 * Waarom een eigen schrijver en geen bibliotheek: we hebben maar vlakken, lijnen, tekst en JPEG nodig.
 * Zo komt er geen dependency bij en bevat de uitvoer niets wat wij niet bedoelden. Tekst staat als echte
 * tekst in de PDF (standaardlettertypes Helvetica, WinAnsi), dus ze is selecteerbaar en doorzoekbaar.
 * Er is geen netwerk bij betrokken: alles gebeurt in het geheugen van de browser (ADR-0001).
 *
 * Coördinaten van de bewerkingen: punten (1/72 inch), oorsprong linksboven, y naar onder.
 *
 * Toegankelijkheid (review #28, "PDF/UA waar haalbaar"): de PDF is getagd. Tekst en afbeeldingen met een
 * `tag` komen als gemarkeerde inhoud in een structuurboom (Document, H1..H6, P, Figure met /Alt), in de
 * volgorde van hun `id`; zo bepaalt de aanroeper de leesvolgorde, los van de tekenvolgorde. Al de rest
 * (vlakken, lijnen, verbindingen, afbeeldingen zonder beschrijving) is opmaak en staat als /Artifact,
 * zodat een screenreader het overslaat. Volledige PDF/UA halen we niet: dat vraagt ingebedde lettertypes
 * en XMP-metadata (zie de restrisico's in de PR).
 */

export type Rgb = readonly [number, number, number] // 0..1

export type Op =
  | { k: 'rect'; x: number; y: number; w: number; h: number; fill?: Rgb; stroke?: Rgb; lineWidth?: number; radius?: number }
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; color: Rgb; width: number; dash?: number[] }
  | { k: 'path'; segs: PathSeg[]; stroke?: Rgb; fill?: Rgb; width?: number; opacity?: number }
  | {
      k: 'text'
      x: number
      y: number
      text: string
      size: number
      bold?: boolean
      italic?: boolean
      color: Rgb
      /** Gemeten breedte op het blad (punten): het woord wordt horizontaal naar deze breedte geschaald. */
      w?: number
      tag?: StructTag
      /**
       * Een woord dat over regels breekt: de volgende stukken, elk op hun eigen regel. Alle stukken staan
       * in één stuk gemarkeerde inhoud met `actualText` (het hele woord), zodat zoeken het woord vindt.
       */
      frags?: TextFrag[]
      actualText?: string
    }
  | { k: 'image'; x: number; y: number; w: number; h: number; jpeg: Uint8Array; pxW: number; pxH: number; tag?: StructTag }

export interface TextFrag {
  x: number
  y: number
  text: string
  w?: number
}

export type StructRole = 'H1' | 'H2' | 'H3' | 'H4' | 'H5' | 'H6' | 'P' | 'Figure'

/** Structuurelement waartoe een bewerking hoort. Gelijke `id` = hetzelfde element; `id` bepaalt de leesvolgorde. */
export interface StructTag {
  role: StructRole
  id: number
  /** Alternatieve tekst, alleen voor een Figure. */
  alt?: string
}

export type PathSeg =
  | { c: 'M'; p: [number, number] }
  | { c: 'L'; p: [number, number] }
  | { c: 'C'; p: [number, number, number, number, number, number] }
  | { c: 'Z' }

export interface PdfPage {
  width: number
  height: number
  ops: Op[]
}

export interface PdfDocument {
  title: string
  /** Weggelaten of leeg: geen /Author in de documenteigenschappen. */
  author?: string
  subject: string
  creator: string
  created: Date
  lang: string
  pages: PdfPage[]
}

const CP1252_EXTRA: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
  0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
}

/** Letters zonder ontbinding in Unicode (NFD), met hun basisletter. */
const BASE_LETTER: Record<string, string> = { ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i', ħ: 'h', Ħ: 'H', ŀ: 'l', Ŀ: 'L' }

function winAnsiByte(cp: number): number | null {
  if (cp === 0xa0 || cp === 0x202f) return 0x20
  if (cp === 0x09 || cp === 0x0a || cp === 0x0d) return 0x20
  if (cp >= 0x20 && cp < 0x7f) return cp
  if (cp >= 0xa1 && cp <= 0xff) return cp
  return CP1252_EXTRA[cp] ?? null
}

/**
 * Zet tekst om naar WinAnsi (de codering van de standaardlettertypes). Een teken dat er niet in zit,
 * wordt zijn basisletter (Ş wordt S, ő wordt o), en anders een vraagteken; `replaced` somt die tekens op.
 *
 * Waarom niet stil: namen als Şeyma of Łukasz komen veel voor, en in een dossierstuk mag een naam niet
 * ongemerkt veranderen. De aanroeper waarschuwt de gebruiker met `replaced`, en de schrijver bewaart de
 * echte tekst als /ActualText, zodat zoeken en kopiëren in de PDF de juiste naam geven. Waarom geen
 * ingebed lettertype: het app-lettertype is alleen een Latijnse WOFF2-subset (ook zonder ş en ł), en een
 * lettertype in de PDF inbedden vraagt een TrueType-subsetter, dus een nieuwe dependency.
 */
export function encodeWinAnsi(text: string): { bytes: Uint8Array; replaced: string[] } {
  const out: number[] = []
  const replaced: string[] = []
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    if (cp < 0x20 && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) continue
    const direct = winAnsiByte(cp)
    if (direct !== null) {
      out.push(direct)
      continue
    }
    if (!replaced.includes(ch)) replaced.push(ch)
    const base = BASE_LETTER[ch] ?? ch.normalize('NFD').replace(/\p{M}+/gu, '')
    const b = base.length === 1 ? winAnsiByte(base.codePointAt(0)!) : null
    out.push(b ?? 0x3f)
  }
  return { bytes: Uint8Array.from(out), replaced }
}

/** Alleen de bytes van `encodeWinAnsi`. */
export const toWinAnsi = (text: string): Uint8Array => encodeWinAnsi(text).bytes

/** Alle tekens die in de PDF door een ander teken vervangen worden, zonder dubbels, in volgorde van voorkomen. */
export function replacedCharacters(pages: PdfPage[]): string[] {
  const all: string[] = []
  for (const p of pages) for (const op of p.ops) if (op.k === 'text') for (const ch of encodeWinAnsi(op.actualText ?? op.text).replaced) if (!all.includes(ch)) all.push(ch)
  return all
}

const enc = new TextEncoder()
const bytes = (s: string) => enc.encode(s) // alleen ASCII, door de aanroeper bewaakt
const num = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : '0')

function literal(b: Uint8Array): string {
  let s = '('
  for (const c of b) {
    if (c === 0x28 || c === 0x29 || c === 0x5c) s += '\\' + String.fromCharCode(c)
    else if (c < 0x20 || c > 0x7e) s += '\\' + c.toString(8).padStart(3, '0')
    else s += String.fromCharCode(c)
  }
  return s + ')'
}

/** PDF-tekststring in UTF-16BE met BOM (voor titel, /Alt, /ActualText, ...). */
function unicodeString(s: string): string {
  let hex = 'FEFF'
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0')
  return `<${hex}>`
}

const pdfDate = (d: Date) => {
  const p = (n: number, l = 2) => String(n).padStart(l, '0')
  return `D:${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
}

const color = (c: Rgb, stroke: boolean) => `${c.map(num).join(' ')} ${stroke ? 'RG' : 'rg'}`
const fontName = (bold?: boolean, italic?: boolean) => (bold ? (italic ? 'F4' : 'F2') : italic ? 'F3' : 'F1')
const K = 0.5522847498 // cirkelbenadering met Béziers

function rectPath(x: number, y: number, w: number, h: number, r: number): string {
  if (r <= 0) return `${num(x)} ${num(y)} ${num(w)} ${num(h)} re`
  const k = r * K
  const x2 = x + w
  const y2 = y + h
  return [
    `${num(x + r)} ${num(y)} m`,
    `${num(x2 - r)} ${num(y)} l`,
    `${num(x2 - r + k)} ${num(y)} ${num(x2)} ${num(y + r - k)} ${num(x2)} ${num(y + r)} c`,
    `${num(x2)} ${num(y2 - r)} l`,
    `${num(x2)} ${num(y2 - r + k)} ${num(x2 - r + k)} ${num(y2)} ${num(x2 - r)} ${num(y2)} c`,
    `${num(x + r)} ${num(y2)} l`,
    `${num(x + r - k)} ${num(y2)} ${num(x)} ${num(y2 - r + k)} ${num(x)} ${num(y2 - r)} c`,
    `${num(x)} ${num(y + r)} l`,
    `${num(x)} ${num(y + r - k)} ${num(x + r - k)} ${num(y)} ${num(x + r)} ${num(y)} c`,
    'h',
  ].join('\n')
}

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((t, p) => t + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export function buildPdf(doc: PdfDocument): Uint8Array {
  const chunks: Uint8Array[] = []
  const offsets: number[] = []
  let size = 0
  const push = (b: Uint8Array) => {
    chunks.push(b)
    size += b.length
  }
  const object = (id: number, body: Uint8Array | string) => {
    offsets[id] = size
    push(bytes(`${id} 0 obj\n`))
    push(typeof body === 'string' ? bytes(body) : body)
    push(bytes('\nendobj\n'))
  }
  const stream = (dict: string, data: Uint8Array) =>
    concat([bytes(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, bytes('\nendstream')])

  // Objectnummers: 1 catalogus, 2 pagina's, 3-6 lettertypes, 7 info; daarna per pagina, afbeeldingen, structuur.
  let next = 8
  const pageIds = doc.pages.map(() => ({ page: next++, content: next++ }))
  const images: { id: number; jpeg: Uint8Array; pxW: number; pxH: number }[] = []
  // Per structuur-id: de rol, de beschrijving en de stukken gemarkeerde inhoud (pagina + MCID).
  const elems = new Map<number, { role: StructRole; alt?: string; kids: { page: number; mcid: number }[] }>()
  // Per pagina, per MCID: het structuur-id (voor de ParentTree).
  const pageMcids: number[][] = doc.pages.map(() => [])
  const contents = doc.pages.map((p, pageIndex) => {
    const lines: string[] = []
    // Waarom elke bewerking apart markeren: zo hoort elk stuk inhoud bij precies één structuurelement
    // (of is het opmaak), wat PDF/UA vraagt; de bestandsgrootte maakt hier niet uit.
    const open = (tag: StructTag | undefined) => {
      if (!tag) return lines.push('/Artifact BMC')
      const mcid = pageMcids[pageIndex].length
      pageMcids[pageIndex].push(tag.id)
      const e = elems.get(tag.id) ?? { role: tag.role, alt: tag.alt, kids: [] }
      e.kids.push({ page: pageIndex, mcid })
      elems.set(tag.id, e)
      lines.push(`/${tag.role} << /MCID ${mcid} >> BDC`)
    }
    for (const op of p.ops) {
      const Y = (y: number) => p.height - y
      if (op.k === 'rect') {
        const r = Math.max(0, Math.min(op.radius ?? 0, op.w / 2, op.h / 2))
        open(undefined)
        lines.push('q')
        if (op.fill) lines.push(color(op.fill, false))
        if (op.stroke) lines.push(color(op.stroke, true), `${num(op.lineWidth ?? 1)} w`)
        lines.push(rectPath(op.x, Y(op.y + op.h), op.w, op.h, r))
        lines.push(op.fill && op.stroke ? 'B' : op.fill ? 'f' : 'S', 'Q', 'EMC')
      } else if (op.k === 'line') {
        open(undefined)
        lines.push('q', color(op.color, true), `${num(op.width)} w`)
        if (op.dash) lines.push(`[${op.dash.map(num).join(' ')}] 0 d`)
        lines.push(`${num(op.x1)} ${num(Y(op.y1))} m ${num(op.x2)} ${num(Y(op.y2))} l S`, 'Q', 'EMC')
      } else if (op.k === 'path') {
        open(undefined)
        lines.push('q')
        if (op.stroke) lines.push(color(op.stroke, true), `${num(op.width ?? 1)} w`, '1 j 1 J')
        if (op.fill) lines.push(color(op.fill, false))
        for (const s of op.segs) {
          if (s.c === 'M') lines.push(`${num(s.p[0])} ${num(Y(s.p[1]))} m`)
          else if (s.c === 'L') lines.push(`${num(s.p[0])} ${num(Y(s.p[1]))} l`)
          else if (s.c === 'C') lines.push(`${num(s.p[0])} ${num(Y(s.p[1]))} ${num(s.p[2])} ${num(Y(s.p[3]))} ${num(s.p[4])} ${num(Y(s.p[5]))} c`)
          else lines.push('h')
        }
        lines.push(op.fill && op.stroke ? 'B' : op.fill ? 'f' : 'S', 'Q', 'EMC')
      } else if (op.k === 'text') {
        // Waarom Tz: de breedte op het blad is gemeten in het app-lettertype, de PDF tekent Helvetica.
        // Elk woord staat los op zijn gemeten plaats; zonder schaal lopen woorden in elkaar over of
        // buiten de kaart. Begrensd, zodat een rare meting geen onleesbaar smalle of brede tekst geeft.
        const parts = [{ x: op.x, y: op.y, text: op.text, w: op.w }, ...(op.frags ?? [])].flatMap((f) => {
          const { bytes: b } = encodeWinAnsi(f.text)
          return b.length === 0 ? [] : [{ ...f, b }]
        })
        if (parts.length === 0) continue
        const whole = op.actualText ?? op.text
        const replaced = encodeWinAnsi(whole).replaced
        open(op.tag)
        // ActualText bij vervangen tekens, en bij een woord in meerdere stukken: de tekst van het geheel.
        const span = replaced.length > 0 || parts.length > 1
        if (span) lines.push(`/Span << /ActualText ${unicodeString(whole)} >> BDC`)
        for (const f of parts) {
          const natural = helveticaWidth(f.b, op.size, op.bold)
          const tz = f.w !== undefined && f.w > 0 && natural > 0 ? Math.min(200, Math.max(50, (100 * f.w) / natural)) : 100
          lines.push('BT', color(op.color, false), `/${fontName(op.bold, op.italic)} ${num(op.size)} Tf`, `${num(tz)} Tz`, `${num(f.x)} ${num(Y(f.y))} Td`, `${literal(f.b)} Tj`, 'ET')
        }
        if (span) lines.push('EMC')
        lines.push('EMC')
      } else {
        const name = `Im${images.length + 1}`
        images.push({ id: -1, jpeg: op.jpeg, pxW: op.pxW, pxH: op.pxH })
        // Een afbeelding zonder beschrijving is versiering (Artifact): een Figure zonder /Alt is fout in PDF/UA.
        const tag = op.tag?.role === 'Figure' && op.tag.alt?.trim() ? op.tag : undefined
        open(tag)
        lines.push('q', `${num(op.w)} 0 0 ${num(op.h)} ${num(op.x)} ${num(Y(op.y + op.h))} cm`, `/${name} Do`, 'Q', 'EMC')
      }
    }
    return lines.join('\n')
  })
  images.forEach((im) => (im.id = next++))
  const rootId = next++
  const documentId = next++
  const order = [...elems.keys()].sort((a, b) => a - b)
  const elemIds = new Map(order.map((id) => [id, next++]))

  push(bytes('%PDF-1.7\n'))
  push(Uint8Array.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])) // binaire markering

  object(
    1,
    `<< /Type /Catalog /Pages 2 0 R /Lang ${literal(bytes(doc.lang))} /MarkInfo << /Marked true >> /StructTreeRoot ${rootId} 0 R /ViewerPreferences << /DisplayDocTitle true >> >>`,
  )
  object(2, `<< /Type /Pages /Kids [${pageIds.map((p) => `${p.page} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)
  ;['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'].forEach((f, i) =>
    object(3 + i, `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`),
  )
  // Een e-mailadres hoort nooit in de documenteigenschappen (privacy, ADR-0001); we weigeren elke waarde met '@'.
  const author = doc.author?.trim() && !doc.author.includes('@') ? ` /Author ${unicodeString(doc.author)}` : ''
  object(
    7,
    `<< /Title ${unicodeString(doc.title)}${author} /Subject ${unicodeString(doc.subject)} /Creator ${unicodeString(doc.creator)} /Producer ${unicodeString(doc.creator)} /CreationDate (${pdfDate(doc.created)}) /ModDate (${pdfDate(doc.created)}) >>`,
  )

  let imageIndex = 0
  doc.pages.forEach((p, i) => {
    const usedImages: string[] = []
    for (const op of p.ops) if (op.k === 'image') usedImages.push(`/Im${++imageIndex} ${images[imageIndex - 1].id} 0 R`)
    const xobj = usedImages.length ? ` /XObject << ${usedImages.join(' ')} >>` : ''
    object(
      pageIds[i].page,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.width)} ${num(p.height)}] /StructParents ${i} /Tabs /S /Contents ${pageIds[i].content} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>${xobj} >> >>`,
    )
    object(pageIds[i].content, stream('', bytes(contents[i])))
  })
  for (const im of images) {
    object(im.id, stream(`/Type /XObject /Subtype /Image /Width ${im.pxW} /Height ${im.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, im.jpeg))
  }

  const parentTree = pageMcids.map((ids, i) => `${i} [${ids.map((id) => `${elemIds.get(id)} 0 R`).join(' ')}]`).join(' ')
  object(rootId, `<< /Type /StructTreeRoot /K ${documentId} 0 R /ParentTree << /Nums [${parentTree}] >> /ParentTreeNextKey ${doc.pages.length} >>`)
  object(documentId, `<< /Type /StructElem /S /Document /P ${rootId} 0 R /K [${order.map((id) => `${elemIds.get(id)} 0 R`).join(' ')}] >>`)
  for (const id of order) {
    const e = elems.get(id)!
    const kids = e.kids.map((k) => `<< /Type /MCR /Pg ${pageIds[k.page].page} 0 R /MCID ${k.mcid} >>`).join(' ')
    const alt = e.role === 'Figure' && e.alt ? ` /Alt ${unicodeString(e.alt)}` : ''
    object(elemIds.get(id)!, `<< /Type /StructElem /S /${e.role} /P ${documentId} 0 R /Pg ${pageIds[e.kids[0].page].page} 0 R /K [${kids}]${alt} >>`)
  }

  const xrefAt = size
  const count = next
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`
  for (let id = 1; id < count; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  xref += `trailer\n<< /Size ${count} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`
  push(bytes(xref))
  return concat(chunks)
}
