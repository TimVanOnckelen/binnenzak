/*
 * Fictieve Word-documenten voor de tests van #193, gebouwd met de `docx`-bibliotheek die de export
 * al gebruikt. Er staat dus geen binair bestand in de repo, en alles is verzonnen: geen echte
 * namen, geen echte nummers (de nummers hieronder bestaan niet).
 */
import { Document, HeadingLevel, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx'
import { deflateRawSync, crc32 } from 'node:zlib'
import { unzip } from '../export/leesZip'

const p = (tekst: string) => new Paragraph({ children: [new TextRun(tekst)] })
const kop = (tekst: string) => new Paragraph({ text: tekst, heading: HeadingLevel.HEADING_2 })
const vet = (tekst: string) => new Paragraph({ children: [new TextRun({ text: tekst, bold: true })] })
const punt = (tekst: string) => new Paragraph({ text: tekst, bullet: { level: 0 } })
const cel = (blokken: Paragraph[], vulling?: string) =>
  new TableCell({ children: blokken, ...(vulling ? { shading: { type: ShadingType.CLEAR, fill: vulling, color: 'auto' } } : {}) })
const tabel = (rijen: TableCell[][]) =>
  new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: rijen.map((r) => new TableRow({ children: r })) })

const bouw = async (children: (Paragraph | Table)[]): Promise<Uint8Array> =>
  new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children }] })))

/** Met koppen en opsommingen: de klassieke opbouw. */
export const metKoppen = () =>
  bouw([
    p('Signaleringsplan voor Voorbeeld'),
    kop('Groen: rustig en tevreden'),
    p('Signalen:'),
    punt('Zingt zacht tijdens het spelen'),
    punt('Eet goed mee'),
    p('Wat doe ik?'),
    punt('Een compliment geven'),
    p('Wat doe ik niet?'),
    punt('Te veel vragen stellen'),
    kop('Oranje: spanning'),
    p('Signalen:'),
    punt('Wordt stil en trekt zich terug'),
    p('Triggers:'),
    punt('Onverwachte veranderingen in de dag'),
    p('Wat doe ik?'),
    punt('Rustig naast Voorbeeld zitten'),
    kop('Rood: crisis'),
    p('Signalen: roept en loopt weg'),
    p('Wat doe ik niet?'),
    punt('Aanraken zonder te vragen'),
    p('Contactpersonen'),
    p('Moeder: 0470 00 00 00'),
    p('Begeleider van dienst: 011 00 00 00, bellen bij rood'),
    p('Tekst zonder plaats in het plan.'),
  ])

/** Met tabellen: een kolom per fase en een rij per soort inhoud, plus een tabel met contacten. */
export const metTabellen = () =>
  bouw([
    p('Plan in een tabel'),
    tabel([
      [cel([p('')]), cel([p('Groen')]), cel([p('Oranje')]), cel([p('Rood')])],
      [cel([p('Signalen')]), cel([p('Lacht veel')]), cel([p('Praat luider'), p('Beweegt veel')]), cel([p('Gooit met spullen')])],
      [cel([p('Wat doe ik?')]), cel([p('Samen iets leuks doen')]), cel([p('Een korte pauze voorstellen')]), cel([p('Afstand houden en rustig praten')])],
      [cel([p('Wat doe ik niet?')]), cel([p('Niets bijzonders')]), cel([p('Discussiëren')]), cel([p('Vastpakken')])],
    ]),
    p('Contactpersonen'),
    tabel([
      [cel([p('Rol')]), cel([p('Telefoon')]), cel([p('Wanneer')])],
      [cel([p('Grootmoeder')]), cel([p('0470 11 11 11')]), cel([p('Bij oranje')])],
      [cel([p('Teamleider')]), cel([p('011 22 22 22')]), cel([p('Altijd bij rood')])],
    ]),
  ])

/** Met kleurvlakken: de fase staat in een gekleurde cel naast zijn inhoud. */
export const metKleurvlakken = () =>
  bouw([
    tabel([
      [cel([vet('Groen')], '00B050'), cel([p('Signalen: speelt rustig'), p('Doen: samen tekenen'), p('Niet doen: storen')])],
      [cel([vet('Oranje')], 'FFC000'), cel([p('Signalen: friemelt'), p('Doen: vragen of het gaat'), p('Niet doen: dwingen')])],
      [cel([vet('Rood')], 'FF0000'), cel([p('Signalen: schreeuwt'), p('Doen: rust bieden'), p('Niet doen: boos worden')])],
    ]),
  ])

/** Alleen tekst, geen enkele herkenbare structuur. */
export const zonderStructuur = () => bouw([p('Een gewone brief zonder plan.'), p('Tweede alinea met & en <tekens>.')])

/** Een zip opnieuw opbouwen met extra onderdelen (voor macro's en ingesloten bestanden). */
export function metExtraOnderdelen(docx: Uint8Array, extra: Record<string, string>): Uint8Array {
  const onderdelen: Record<string, Uint8Array> = { ...unzip(docx) }
  for (const [naam, tekst] of Object.entries(extra)) onderdelen[naam] = new TextEncoder().encode(tekst)
  return maakZip(onderdelen)
}

export function maakZip(onderdelen: Record<string, Uint8Array>): Uint8Array {
  const delen: Uint8Array[] = []
  const centraal: Uint8Array[] = []
  let positie = 0
  const u16 = (n: number) => new Uint8Array([n & 255, (n >> 8) & 255])
  const u32 = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255])
  const lijm = (...a: Uint8Array[]) => {
    const uit = new Uint8Array(a.reduce((n, x) => n + x.length, 0))
    let o = 0
    for (const x of a) {
      uit.set(x, o)
      o += x.length
    }
    return uit
  }
  for (const [naam, data] of Object.entries(onderdelen)) {
    const n = new TextEncoder().encode(naam)
    const c = new Uint8Array(deflateRawSync(data))
    const crc = crc32(data)
    const lokaal = lijm(u32(0x04034b50), u16(20), u16(0), u16(8), u16(0), u16(0), u32(crc), u32(c.length), u32(data.length), u16(n.length), u16(0), n, c)
    centraal.push(lijm(u32(0x02014b50), u16(20), u16(20), u16(0), u16(8), u16(0), u16(0), u32(crc), u32(c.length), u32(data.length), u16(n.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(positie), n))
    delen.push(lokaal)
    positie += lokaal.length
  }
  const cd = lijm(...centraal)
  return lijm(...delen, cd, u32(0x06054b50), u16(0), u16(0), u16(centraal.length), u16(centraal.length), u32(cd.length), u32(positie), u16(0))
}

/** Een OLE-container, zoals een met een wachtwoord versleuteld Word-bestand of een oud .doc. */
export const versleuteldDocx = () => new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(600).fill(0)])
