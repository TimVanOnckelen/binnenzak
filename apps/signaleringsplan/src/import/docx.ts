/*
 * Een .docx lokaal lezen (#193). Alles gebeurt in de browser, in het geheugen:
 * - het bestand gaat nergens heen en wordt nergens bewaard (ADR-0001); alleen de tekst gaat naar
 *   het voorstel, en die leeft hoogstens tot de begeleider bevestigt of annuleert;
 * - mammoth (BSD-2) leest alleen de tekst. Macro's (vbaProject.bin), ingesloten objecten,
 *   afbeeldingen en externe verwijzingen worden niet uitgevoerd, niet geladen en niet gelezen;
 * - mammoth wordt pas geladen als iemand een bestand kiest (dynamische import), zodat de app zonder
 *   import niet zwaarder wordt.
 *
 * Fouten dragen alleen een vaste code, nooit tekst uit het bestand of de bestandsnaam (B-16).
 */
import type { Blok, Regel } from './voorstel'

/** Een plan is tekst; vijf megabyte is ruim, en past bij de grens "groot" van een planbestand. */
export const MAX_DOCX_BYTES = 5_000_000
/** Een zipbom: de som van de uitgepakte groottes mag niet ver boven wat tekst nodig heeft. */
const MAX_UITGEPAKT_BYTES = 50_000_000
const MAX_ZIP_ONDERDELEN = 2000

export type ImportCode = 'teGroot' | 'versleuteld' | 'beschadigd' | 'leeg'

export class ImportFout extends Error {
  readonly code: ImportCode
  constructor(code: ImportCode) {
    super(code)
    this.name = 'ImportFout'
    this.code = code
  }
}

/** Oude .doc en met een wachtwoord versleutelde Office-bestanden zijn een OLE-container, geen zip. */
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/**
 * Controleert de zip zonder iets uit te pakken: de signatuur, het aantal en de grootte van de
 * onderdelen, versleutelde onderdelen en de aanwezigheid van het hoofddocument.
 */
export function controleerDocx(bytes: Uint8Array): void {
  leesDirectory(bytes)
}

interface ZipOnderdeel {
  naam: string
  methode: number
  gecomprimeerd: number
  opgegeven: number
  lokaal: number
}

function leesDirectory(bytes: Uint8Array): ZipOnderdeel[] {
  if (OLE.every((b, i) => bytes[i] === b)) throw new ImportFout('versleuteld')
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ImportFout('beschadigd')
  try {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let eocd = bytes.length - 22
    const ondergrens = Math.max(0, bytes.length - 22 - 65535)
    while (eocd >= ondergrens && v.getUint32(eocd, true) !== 0x06054b50) eocd -= 1
    if (eocd < ondergrens) throw new ImportFout('beschadigd')
    const aantal = v.getUint16(eocd + 10, true)
    if (aantal > MAX_ZIP_ONDERDELEN) throw new ImportFout('teGroot')
    let p = v.getUint32(eocd + 16, true)
    let totaal = 0
    let heeftDocument = false
    const onderdelen: ZipOnderdeel[] = []
    for (let i = 0; i < aantal; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new ImportFout('beschadigd')
      if (v.getUint16(p + 8, true) & 1) throw new ImportFout('versleuteld')
      totaal += v.getUint32(p + 24, true)
      const nl = v.getUint16(p + 28, true)
      const naam = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl))
      if (naam === 'word/document.xml') heeftDocument = true
      onderdelen.push({ naam, methode: v.getUint16(p + 10, true), gecomprimeerd: v.getUint32(p + 20, true), opgegeven: v.getUint32(p + 24, true), lokaal: v.getUint32(p + 42, true) })
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
    }
    if (totaal > MAX_UITGEPAKT_BYTES) throw new ImportFout('teGroot')
    // Een versleuteld .docx met een wachtwoord is een OLE-container (hierboven); een zip zonder
    // hoofddocument is geen Word-bestand.
    if (!heeftDocument) throw new ImportFout('beschadigd')
    return onderdelen
  } catch (e) {
    throw e instanceof ImportFout ? e : new ImportFout('beschadigd')
  }
}

/**
 * De opgegeven groottes in de directory zijn claims van het bestand zelf. Hier pakken we elk
 * onderdeel begrensd uit (stroom, nooit alles in het geheugen) en eisen dat het precies zo groot
 * is als opgegeven. Pas daarna mag mammoth het volledig uitpakken: dan is de grens bewezen en kan
 * een zipbom met een kleine opgegeven grootte niet meer door.
 */
export async function controleerUitpakken(bytes: Uint8Array): Promise<void> {
  const onderdelen = leesDirectory(bytes)
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let totaal = 0
  for (const o of onderdelen) {
    if (o.naam.endsWith('/')) continue
    if (o.opgegeven > MAX_UITGEPAKT_BYTES) throw new ImportFout('teGroot')
    let echt: number
    try {
      if (v.getUint32(o.lokaal, true) !== 0x04034b50) throw new ImportFout('beschadigd')
      const start = o.lokaal + 30 + v.getUint16(o.lokaal + 26, true) + v.getUint16(o.lokaal + 28, true)
      const data = bytes.subarray(start, start + o.gecomprimeerd)
      if (data.length !== o.gecomprimeerd) throw new ImportFout('beschadigd')
      const limiet = Math.min(o.opgegeven, MAX_UITGEPAKT_BYTES - totaal)
      if (o.methode === 0) echt = data.length
      else if (o.methode === 8) echt = await telUitgepakt(data, limiet)
      else throw new ImportFout('beschadigd')
    } catch (e) {
      throw e instanceof ImportFout ? e : new ImportFout('beschadigd')
    }
    if (echt > o.opgegeven || totaal + echt > MAX_UITGEPAKT_BYTES) throw new ImportFout('teGroot')
    if (echt !== o.opgegeven) throw new ImportFout('beschadigd')
    totaal += echt
  }
}

/** Pakt deflate-data uit als stroom en stopt zodra er meer dan `limiet` bytes uitkomen. */
async function telUitgepakt(data: Uint8Array, limiet: number): Promise<number> {
  const ds = new DecompressionStream('deflate-raw')
  const schrijver = ds.writable.getWriter()
  // Schrijven en lezen lopen naast elkaar; een afgebroken stroom geeft een fout die we negeren.
  void schrijver.write(data as BufferSource).then(() => schrijver.close()).catch(() => undefined)
  const lezer = ds.readable.getReader()
  let n = 0
  try {
    for (;;) {
      const { done, value } = await lezer.read()
      if (done) return n
      n += value.length
      if (n > limiet) {
        await lezer.cancel().catch(() => undefined)
        return n
      }
    }
  } finally {
    lezer.releaseLock()
  }
}

/* ---------- html (van mammoth) naar blokken ---------- */

const KOPPEN = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6'])

/** Een alinea die helemaal vet is, telt als kop: veel plannen gebruiken vet in plaats van een kopstijl. */
function heleVet(el: Element): boolean {
  const tekst = (el.textContent ?? '').trim()
  if (!tekst) return false
  const kinderen = [...el.childNodes].filter((n) => (n.textContent ?? '').trim() !== '')
  return kinderen.length > 0 && kinderen.every((n) => n.nodeType === 1 && ['STRONG', 'B'].includes((n as Element).tagName))
}

function regelsVan(el: Element, kop: boolean): Regel[] {
  const kopie = el.cloneNode(true) as Element
  // Een regeleinde binnen een alinea is een nieuwe regel; geneste lijsten horen er niet bij.
  kopie.querySelectorAll('ul,ol').forEach((n) => n.remove())
  kopie.querySelectorAll('br').forEach((br) => br.replaceWith('\n'))
  return (kopie.textContent ?? '').split('\n').map((tekst) => ({ tekst, kop })).filter((r) => r.tekst.trim() !== '')
}

function blokkenVan(node: Element): Blok[] {
  const uit: Blok[] = []
  for (const kind of Array.from(node.children)) {
    const tag = kind.tagName
    if (KOPPEN.has(tag)) {
      for (const regel of regelsVan(kind, true)) uit.push({ soort: 'regel', regel })
    } else if (tag === 'P') {
      const kop = heleVet(kind)
      for (const regel of regelsVan(kind, kop)) uit.push({ soort: 'regel', regel })
    } else if (tag === 'UL' || tag === 'OL') {
      for (const li of Array.from(kind.children)) {
        if (li.tagName !== 'LI') continue
        for (const regel of regelsVan(li, false)) uit.push({ soort: 'regel', regel })
        uit.push(...blokkenVan(li))
      }
    } else if (tag === 'TABLE') {
      const rijen = Array.from((kind as HTMLTableElement).rows).map((rij) =>
        Array.from(rij.cells).map((cel) =>
          blokkenVan(cel).flatMap((b) => (b.soort === 'regel' ? [b.regel] : b.tabel.rijen.flat(2))),
        ),
      )
      uit.push({ soort: 'tabel', tabel: { rijen } })
    } else {
      uit.push(...blokkenVan(kind))
    }
  }
  return uit
}

/** Mammoth-html naar blokken. Een inerte DOMParser: scripts lopen niet, afbeeldingen laden niet. */
export function blokkenUitHtml(html: string): Blok[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return blokkenVan(doc.body)
}

/** Leest het bestand lokaal en geeft de blokken tekst. Gooit alleen `ImportFout`. */
export async function leesDocx(file: Blob): Promise<Blok[]> {
  if (file.size > MAX_DOCX_BYTES) throw new ImportFout('teGroot')
  let buffer: ArrayBuffer
  try {
    buffer = await file.arrayBuffer()
  } catch {
    throw new ImportFout('beschadigd')
  }
  const bytes = new Uint8Array(buffer)
  controleerDocx(bytes)
  await controleerUitpakken(bytes)
  let html: string
  try {
    const mammoth = (await import('mammoth')).default
    // Geen afbeeldingen: ze worden niet gelezen (de functie wordt nooit aangeroepen) en we nemen er
    // niets van over. Een externe verwijzing wordt nergens opgehaald.
    const r = await mammoth.convertToHtml({ arrayBuffer: buffer }, { convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })) })
    html = r.value
  } catch {
    throw new ImportFout('beschadigd')
  }
  const blokken = blokkenUitHtml(html)
  if (blokken.length === 0) throw new ImportFout('leeg')
  return blokken
}
