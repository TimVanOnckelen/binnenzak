/*
 * Minimale PDF-schrijver voor de PDF-export (#28, B-02).
 *
 * Waarom een eigen schrijver en geen bibliotheek: we hebben maar vlakken, lijnen, tekst en JPEG nodig.
 * Zo komt er geen dependency bij en bevat de uitvoer niets wat wij niet bedoelden. Tekst staat als echte
 * tekst in de PDF (standaardlettertypes Helvetica, WinAnsi), dus ze is selecteerbaar en doorzoekbaar.
 * Er is geen netwerk bij betrokken: alles gebeurt in het geheugen van de browser (ADR-0001).
 *
 * Coördinaten van de bewerkingen: punten (1/72 inch), oorsprong linksboven, y naar onder.
 */

export type Rgb = readonly [number, number, number] // 0..1

export type Op =
  | { k: 'rect'; x: number; y: number; w: number; h: number; fill?: Rgb; stroke?: Rgb; lineWidth?: number; radius?: number }
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; color: Rgb; width: number; dash?: number[] }
  | { k: 'path'; segs: PathSeg[]; stroke?: Rgb; fill?: Rgb; width?: number; opacity?: number }
  | { k: 'text'; x: number; y: number; text: string; size: number; bold?: boolean; italic?: boolean; color: Rgb }
  | { k: 'image'; x: number; y: number; w: number; h: number; jpeg: Uint8Array; pxW: number; pxH: number }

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
  author: string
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

/** Tekens buiten WinAnsi worden een vraagteken; een niet-afbreekbare spatie een gewone spatie. */
export function toWinAnsi(text: string): Uint8Array {
  const out: number[] = []
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    if (cp === 0xa0 || cp === 0x202f) out.push(0x20)
    else if (cp >= 0x20 && cp < 0x7f) out.push(cp)
    else if (cp >= 0xa1 && cp <= 0xff) out.push(cp)
    else if (CP1252_EXTRA[cp] !== undefined) out.push(CP1252_EXTRA[cp])
    else if (cp === 0x09 || cp === 0x0a || cp === 0x0d) out.push(0x20)
    else if (cp >= 0x20) out.push(0x3f)
  }
  return Uint8Array.from(out)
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

/** PDF-tekststring in UTF-16BE met BOM (voor titel, auteur, ...). */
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

  // Objectnummers: 1 catalogus, 2 pagina's, 3-6 lettertypes, 7 info; daarna per pagina.
  let next = 8
  const pageIds = doc.pages.map(() => ({ page: next++, content: next++ }))
  const images: { id: number; jpeg: Uint8Array; pxW: number; pxH: number }[] = []
  const contents = doc.pages.map((p) => {
    const lines: string[] = []
    for (const op of p.ops) {
      const Y = (y: number) => p.height - y
      if (op.k === 'rect') {
        const r = Math.max(0, Math.min(op.radius ?? 0, op.w / 2, op.h / 2))
        lines.push('q')
        if (op.fill) lines.push(color(op.fill, false))
        if (op.stroke) lines.push(color(op.stroke, true), `${num(op.lineWidth ?? 1)} w`)
        lines.push(rectPath(op.x, Y(op.y + op.h), op.w, op.h, r))
        lines.push(op.fill && op.stroke ? 'B' : op.fill ? 'f' : 'S', 'Q')
      } else if (op.k === 'line') {
        lines.push('q', color(op.color, true), `${num(op.width)} w`)
        if (op.dash) lines.push(`[${op.dash.map(num).join(' ')}] 0 d`)
        lines.push(`${num(op.x1)} ${num(Y(op.y1))} m ${num(op.x2)} ${num(Y(op.y2))} l S`, 'Q')
      } else if (op.k === 'path') {
        lines.push('q')
        if (op.stroke) lines.push(color(op.stroke, true), `${num(op.width ?? 1)} w`, '1 j 1 J')
        if (op.fill) lines.push(color(op.fill, false))
        for (const s of op.segs) {
          if (s.c === 'M') lines.push(`${num(s.p[0])} ${num(Y(s.p[1]))} m`)
          else if (s.c === 'L') lines.push(`${num(s.p[0])} ${num(Y(s.p[1]))} l`)
          else if (s.c === 'C') lines.push(`${num(s.p[0])} ${num(Y(s.p[1]))} ${num(s.p[2])} ${num(Y(s.p[3]))} ${num(s.p[4])} ${num(Y(s.p[5]))} c`)
          else lines.push('h')
        }
        lines.push(op.fill && op.stroke ? 'B' : op.fill ? 'f' : 'S', 'Q')
      } else if (op.k === 'text') {
        const b = toWinAnsi(op.text)
        if (b.length === 0) continue
        lines.push('BT', color(op.color, false), `/${fontName(op.bold, op.italic)} ${num(op.size)} Tf`, `${num(op.x)} ${num(Y(op.y))} Td`, `${literal(b)} Tj`, 'ET')
      } else {
        const name = `Im${images.length + 1}`
        images.push({ id: -1, jpeg: op.jpeg, pxW: op.pxW, pxH: op.pxH })
        lines.push('q', `${num(op.w)} 0 0 ${num(op.h)} ${num(op.x)} ${num(Y(op.y + op.h))} cm`, `/${name} Do`, 'Q')
      }
    }
    return lines.join('\n')
  })
  images.forEach((im) => (im.id = next++))

  push(bytes('%PDF-1.7\n'))
  push(Uint8Array.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])) // binaire markering

  object(1, '<< /Type /Catalog /Pages 2 0 R /Lang ' + literal(bytes(doc.lang)) + ' /ViewerPreferences << /DisplayDocTitle true >> >>')
  object(2, `<< /Type /Pages /Kids [${pageIds.map((p) => `${p.page} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)
  ;['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'].forEach((f, i) =>
    object(3 + i, `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`),
  )
  object(
    7,
    `<< /Title ${unicodeString(doc.title)} /Author ${unicodeString(doc.author)} /Subject ${unicodeString(doc.subject)} /Creator ${unicodeString(doc.creator)} /Producer ${unicodeString(doc.creator)} /CreationDate (${pdfDate(doc.created)}) /ModDate (${pdfDate(doc.created)}) >>`,
  )

  let imageIndex = 0
  doc.pages.forEach((p, i) => {
    const usedImages: string[] = []
    for (const op of p.ops) if (op.k === 'image') usedImages.push(`/Im${++imageIndex} ${images[imageIndex - 1].id} 0 R`)
    const xobj = usedImages.length ? ` /XObject << ${usedImages.join(' ')} >>` : ''
    object(
      pageIds[i].page,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.width)} ${num(p.height)}] /Contents ${pageIds[i].content} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>${xobj} >> >>`,
    )
    object(pageIds[i].content, stream('', bytes(contents[i])))
  })
  for (const im of images) {
    object(im.id, stream(`/Type /XObject /Subtype /Image /Width ${im.pxW} /Height ${im.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, im.jpeg))
  }

  const xrefAt = size
  const count = next
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`
  for (let id = 1; id < count; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  xref += `trailer\n<< /Size ${count} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`
  push(bytes(xref))
  return concat(chunks)
}
