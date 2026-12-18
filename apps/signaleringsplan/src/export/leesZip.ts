/* Alleen voor tests (#192): leest een zip (het Word-bestand) uit, zonder extra dependency. Ondersteunt opslaan en deflate. */
import { inflateRawSync } from 'node:zlib'

export function unzip(bytes: Uint8Array): Record<string, Uint8Array> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = bytes.length - 22
  while (eocd >= 0 && v.getUint32(eocd, true) !== 0x06054b50) eocd -= 1
  if (eocd < 0) throw new Error('Geen zip')
  const aantal = v.getUint16(eocd + 10, true)
  let p = v.getUint32(eocd + 16, true)
  const uit: Record<string, Uint8Array> = {}
  for (let i = 0; i < aantal; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Kapotte zip')
    const methode = v.getUint16(p + 10, true)
    const grootte = v.getUint32(p + 20, true)
    const nl = v.getUint16(p + 28, true)
    const el = v.getUint16(p + 30, true)
    const cl = v.getUint16(p + 32, true)
    const lokaal = v.getUint32(p + 42, true)
    const naam = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl))
    const start = lokaal + 30 + v.getUint16(lokaal + 26, true) + v.getUint16(lokaal + 28, true)
    const data = bytes.subarray(start, start + grootte)
    if (methode !== 0 && methode !== 8) throw new Error(`Onbekende compressie ${methode}`)
    uit[naam] = methode === 0 ? data : new Uint8Array(inflateRawSync(data))
    p += 46 + nl + el + cl
  }
  return uit
}

export const strFromU8 = (d: Uint8Array) => new TextDecoder().decode(d)
