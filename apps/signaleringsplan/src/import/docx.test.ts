import { afterEach, describe, expect, it, vi } from 'vitest'
import { isValidPayloadV1 } from '../format/validate'
import { ImportFout, MAX_DOCX_BYTES, controleerDocx, controleerUitpakken, leesDocx } from './docx'
import { maakVoorstel, naarPlan, type Voorstel } from './voorstel'
import { maakZip, metExtraOnderdelen, metKleurvlakken, metKoppen, metTabellen, versleuteldDocx, zonderStructuur } from './fixtures.testkit'

const blob = (b: Uint8Array) => new Blob([b as BlobPart])
const voorstelUit = async (b: Uint8Array) => maakVoorstel(await leesDocx(blob(b)))
const alleTekst = (v: Voorstel) =>
  [
    ...v.fasen.flatMap((f) => [f.naam, f.omschrijving, ...f.signalen, ...f.doen, ...f.nietDoen, ...f.triggers]),
    ...v.contacten.flatMap((c) => [c.rol, c.naam, c.telefoon, c.wanneer]),
    ...v.nietIngedeeld,
  ].join('\n')
const teksten = { nietIngedeeldNaam: 'Niet ingedeeld', nietIngedeeldOmschrijving: 'Nog te ordenen' }

afterEach(() => vi.unstubAllGlobals())

describe('fictieve testdocumenten', () => {
  it('met koppen: fasen, lijsten, contacten en niet ingedeelde tekst', async () => {
    const v = await voorstelUit(await metKoppen())
    expect(v.fasen.map((f) => f.toon)).toEqual(['groen', 'oranje', 'rood'])
    expect(v.fasen[0]).toMatchObject({
      naam: 'Groen',
      omschrijving: 'rustig en tevreden',
      signalen: ['Zingt zacht tijdens het spelen', 'Eet goed mee'],
      doen: ['Een compliment geven'],
      nietDoen: ['Te veel vragen stellen'],
    })
    expect(v.fasen[1].triggers).toEqual(['Onverwachte veranderingen in de dag'])
    expect(v.fasen[2].signalen).toEqual(['roept en loopt weg'])
    expect(v.contacten.map((c) => c.rol)).toEqual(['Moeder', 'Begeleider van dienst'])
    expect(v.contacten[1]).toMatchObject({ telefoon: '011 00 00 00', wanneer: 'bellen bij rood' })
    expect(v.nietIngedeeld).toEqual(['Signaleringsplan voor Voorbeeld', 'Tekst zonder plaats in het plan.'])
  })

  it('met tabellen: een kolom per fase en een tabel met contacten', async () => {
    const v = await voorstelUit(await metTabellen())
    expect(v.fasen.map((f) => f.naam)).toEqual(['Groen', 'Oranje', 'Rood'])
    expect(v.fasen[1].signalen).toEqual(['Praat luider', 'Beweegt veel'])
    expect(v.fasen[2].doen).toEqual(['Afstand houden en rustig praten'])
    expect(v.fasen[2].nietDoen).toEqual(['Vastpakken'])
    expect(v.contacten).toEqual([
      { rol: 'Grootmoeder', naam: '', telefoon: '0470 11 11 11', wanneer: 'Bij oranje' },
      { rol: 'Teamleider', naam: '', telefoon: '011 22 22 22', wanneer: 'Altijd bij rood' },
    ])
    expect(v.nietIngedeeld).toEqual(['Plan in een tabel'])
  })

  it('met kleurvlakken: de fase staat in een gekleurde cel', async () => {
    const v = await voorstelUit(await metKleurvlakken())
    expect(v.fasen.map((f) => [f.naam, f.toon])).toEqual([['Groen', 'groen'], ['Oranje', 'oranje'], ['Rood', 'rood']])
    expect(v.fasen[2]).toMatchObject({ signalen: ['schreeuwt'], doen: ['rust bieden'], nietDoen: ['boos worden'] })
    expect(v.nietIngedeeld).toEqual([])
  })

  it('verliest geen tekst: elk woord staat in een fase, een contact of bij niet ingedeeld', async () => {
    for (const maak of [metKoppen, metTabellen, metKleurvlakken, zonderStructuur]) {
      const v = await voorstelUit(await maak())
      const uit = alleTekst(v)
      // De labels waaruit we de structuur afleiden vallen weg; al het andere moet er nog zijn.
      const labels = /\b(signalen|triggers|doen|niet doen|wat doe ik( niet)?\??|contactpersonen|rol|telefoon|wanneer):?/giu
      for (const regel of v.origineel.flatMap((o) => o.split(' | '))) {
        for (const woord of regel.replace(labels, ' ').split(/[\s:,]+/u).filter(Boolean)) expect(uit, `${woord} ontbreekt`).toContain(woord)
      }
    }
  })

  it('geeft altijd een geldig plan, met de niet ingedeelde tekst als aparte fase', async () => {
    for (const maak of [metKoppen, metTabellen, metKleurvlakken, zonderStructuur]) {
      const v = await voorstelUit(await maak())
      const u = naarPlan(v, true, teksten, () => crypto.randomUUID())
      if (u.soort !== 'plan') throw new Error('plan verwacht')
      expect(isValidPayloadV1(u.plan)).toBe(true)
    }
    const zonder = await voorstelUit(await zonderStructuur())
    expect(zonder.nietIngedeeld).toEqual(['Een gewone brief zonder plan.', 'Tweede alinea met & en <tekens>.'])
  })
})

describe('geen netwerk en geen uitvoering', () => {
  it('doet geen fetch, geen XMLHttpRequest en laadt niets uit een macro of ingesloten bestand', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('netwerk')))
    const xhr = vi.fn()
    const img = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubGlobal('XMLHttpRequest', xhr)
    vi.stubGlobal('Image', img)
    const docx = metExtraOnderdelen(await metKoppen(), {
      'word/vbaProject.bin': 'Sub AutoOpen() : Shell "calc" : End Sub',
      'word/embeddings/oleObject1.bin': 'ingesloten',
      'word/_rels/vbaProject.bin.rels': '<Relationships/>',
    })
    const v = await voorstelUit(docx)
    expect(v.fasen).toHaveLength(3)
    // De macro is nergens tekst geworden en niets is uitgevoerd of opgehaald.
    expect(alleTekst(v)).not.toMatch(/AutoOpen|Shell|ingesloten/u)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    expect(img).not.toHaveBeenCalled()
  })

  it('de importcode bevat geen netwerkaanroepen', () => {
    const bron = import.meta.glob(['./docx.ts', './voorstel.ts'], { query: '?raw', import: 'default', eager: true })
    for (const tekst of Object.values(bron) as string[]) expect(tekst).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|\beval\(|new Function/u)
  })
})

describe('beschermingen', () => {
  const fout = async (b: Uint8Array | Blob) => {
    try {
      await leesDocx(b instanceof Uint8Array ? blob(b) : b)
    } catch (e) {
      return e
    }
    return null
  }

  it('weigert een te groot bestand zonder het te lezen', async () => {
    const groot = { size: MAX_DOCX_BYTES + 1, arrayBuffer: () => Promise.reject(new Error('gelezen')) } as unknown as Blob
    expect(await fout(groot)).toMatchObject({ code: 'teGroot' })
  })
  it('herkent een versleuteld bestand (of een oud .doc)', async () => {
    expect(await fout(versleuteldDocx())).toMatchObject({ code: 'versleuteld' })
  })
  it('herkent een beschadigd bestand', async () => {
    const goed = await metKoppen()
    expect(await fout(goed.subarray(0, 200))).toMatchObject({ code: 'beschadigd' })
    expect(await fout(new TextEncoder().encode('dit is geen zip, maar gewone tekst'))).toMatchObject({ code: 'beschadigd' })
    expect(await fout(new Uint8Array())).toMatchObject({ code: 'beschadigd' })
    // Een zip zonder hoofddocument.
    expect(await fout(maakZip({ 'iets.txt': new TextEncoder().encode('x') }))).toMatchObject({ code: 'beschadigd' })
    // Een hoofddocument dat geen xml is: mammoth faalt, wij melden netjes.
    expect(await fout(maakZip({ 'word/document.xml': new TextEncoder().encode('geen xml <<<') }))).toBeInstanceOf(ImportFout)
  })
  it('weigert een zipbom (uitgepakt veel te groot)', () => {
    const bom = maakZip({ 'word/document.xml': new Uint8Array(60_000_000) })
    expect(bom.length).toBeLessThan(MAX_DOCX_BYTES)
    expect(() => controleerDocx(bom)).toThrowError(expect.objectContaining({ code: 'teGroot' }))
  })
  it('weigert een zipbom die een kleine grootte opgeeft maar groot uitpakt', async () => {
    const bom = maakZip({ 'word/document.xml': new Uint8Array(60_000_000) })
    // Vervals de opgegeven grootte in de centrale directory naar 1 KB.
    const v = new DataView(bom.buffer, bom.byteOffset, bom.byteLength)
    let eocd = bom.length - 22
    while (v.getUint32(eocd, true) !== 0x06054b50) eocd -= 1
    v.setUint32(v.getUint32(eocd + 16, true) + 24, 1024, true)
    expect(() => controleerDocx(bom)).not.toThrow()
    await expect(controleerUitpakken(bom)).rejects.toMatchObject({ code: 'teGroot' })
    await expect(leesDocx(new Blob([bom as BlobPart]))).rejects.toMatchObject({ code: 'teGroot' })
  })
  it('de foutmelding bevat geen tekst uit het bestand', async () => {
    const e = (await fout(maakZip({ 'word/document.xml': new TextEncoder().encode('GEHEIM <<<') }))) as Error
    expect(e.message + String(e.stack).split('\n')[0]).not.toContain('GEHEIM')
  })
})
