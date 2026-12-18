import { describe, expect, it } from 'vitest'
import { buildPdf, encodeWinAnsi, replacedCharacters, toWinAnsi, type Op } from './pdfWriter'
import { authorsLine, buildDossierPdf, cleanAuthors, dossierTransform, editAuthors, footerLayout, footerOps, FOOTER_SIZE, wrapText } from './dossierPdf'
import { fitSheet, linkOps, parseColor, parseLinkPath } from './sheetToPdf'
import { helveticaWidth } from './helvetica'
import type { Layout } from './linkPath'

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b)
const doc = (ops: Op[]) => ({ title: 'T', subject: 'S', creator: 'C', created: new Date(0), lang: 'nl-BE', pages: [{ width: 300, height: 300, ops }] })
/** Het Info-object (documenteigenschappen) uit de trailer. */
const infoDict = (s: string) => {
  const id = /\/Info (\d+) 0 R/.exec(s)![1]
  return new RegExp(`\n${id} 0 obj\n([\\s\\S]*?)\nendobj`).exec(s)![1]
}
/** Een UTF-16BE-hexstring zoals de schrijver die maakt, om namen in de metadata terug te vinden. */
const utf16 = (s: string) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('').toLowerCase()
const info = { name: 'Jan', created: new Date('2026-12-15T10:00:00Z'), version: new Date('2026-12-14T09:30:00Z'), authors: ['An', 'Bram', 'An'] }

describe('pdfWriter', () => {
  it('maakt een geldige structuur met kloppende xref-offsets', () => {
    const b = buildPdf({
      title: 'T', author: 'A', subject: 'S', creator: 'C', created: new Date(0), lang: 'nl-BE',
      pages: [{ width: 100, height: 100, ops: [{ k: 'text', x: 10, y: 20, text: 'Hallo (wereld)', size: 10, color: [0, 0, 0] }] }],
    })
    const s = latin1(b)
    expect(s.startsWith('%PDF-1.7')).toBe(true)
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true)
    expect(s).toContain('/Lang (nl-BE)')
    expect(s).toContain('(Hallo \\(wereld\\)) Tj')
    const start = Number(/startxref\n(\d+)/.exec(s)![1])
    expect(s.slice(start, start + 4)).toBe('xref')
    const entries = [...s.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]))
    entries.forEach((off, i) => expect(s.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`))
  })

  it('zet accenten om naar WinAnsi en onbekende tekens naar een vraagteken', () => {
    expect([...toWinAnsi('é·€')]).toEqual([0xe9, 0xb7, 0x80])
    expect([...toWinAnsi('a中')]).toEqual([0x61, 0x3f])
  })

  // Review #28, punt 1: namen als Şeyma of Łukasz mogen niet stil '?eyma' worden.
  it('vervangt tekens buiten WinAnsi door een gelijkende letter en meldt welke', () => {
    const r = encodeWinAnsi('Şeyma Łukasz ć ő é')
    expect(new TextDecoder('latin1').decode(r.bytes)).toBe('Seyma Lukasz c o é')
    expect(r.replaced).toEqual(['Ş', 'Ł', 'ć', 'ő'])
    expect(encodeWinAnsi('Wonen').replaced).toEqual([])
    expect(encodeWinAnsi('Иван').replaced).toEqual(['И', 'в', 'а', 'н'])
  })
  it('bewaart de echte tekst als ActualText, zodat zoeken en kopiëren de juiste naam geven', () => {
    const s = latin1(buildPdf(doc([{ k: 'text', x: 10, y: 20, text: 'Şeyma', size: 10, color: [0, 0, 0] }])))
    expect(s.toLowerCase()).toContain(`/actualtext <feff${utf16('Şeyma')}>`)
    expect(s).toContain('(Seyma) Tj')
  })
  it('somt de vervangen tekens van het hele document op, zonder dubbels', () => {
    const pages = [{ width: 1, height: 1, ops: [
      { k: 'text', x: 0, y: 0, text: 'Şeyma Şule', size: 9, color: [0, 0, 0] },
      { k: 'text', x: 0, y: 0, text: 'Wonen', size: 9, color: [0, 0, 0] },
    ] as Op[] }]
    expect(replacedCharacters(pages)).toEqual(['Ş'])
  })

  // Review #28, punt 2: Helvetica is breder of smaller dan het schermlettertype.
  it('schaalt een woord horizontaal naar de gemeten breedte', () => {
    const natural = helveticaWidth(toWinAnsi('Dagbesteding'), 12, true)
    expect(natural).toBeGreaterThan(0)
    const s = latin1(buildPdf(doc([{ k: 'text', x: 10, y: 20, text: 'Dagbesteding', size: 12, bold: true, w: natural * 0.8, color: [0, 0, 0] }])))
    const tz = Number(/([\d.]+) Tz/.exec(s)![1])
    expect(tz).toBeCloseTo(80, 1)
    expect((natural * tz) / 100).toBeCloseTo(natural * 0.8, 1)
  })
  it('begrenst de schaal, zodat een rare meting geen onleesbare tekst geeft', () => {
    const s = latin1(buildPdf(doc([{ k: 'text', x: 0, y: 0, text: 'Wonen', size: 12, w: 1, color: [0, 0, 0] }])))
    expect(Number(/([\d.]+) Tz/.exec(s)![1])).toBe(50)
  })
  it('kent de breedtes van Helvetica', () => {
    expect(helveticaWidth(toWinAnsi('W'), 1000)).toBe(944)
    expect(helveticaWidth(toWinAnsi('i'), 1000)).toBe(222)
    expect(helveticaWidth(toWinAnsi('i'), 1000, true)).toBe(278)
  })

  // Review #28, punt 4: een minimale tagstructuur (PDF/UA waar haalbaar).
  it('maakt een getagde PDF met structuur, leesvolgorde en alternatieve tekst', () => {
    const s = latin1(buildPdf(doc([
      { k: 'rect', x: 0, y: 0, w: 10, h: 10, fill: [1, 1, 1] },
      { k: 'text', x: 0, y: 0, text: 'School', size: 9, color: [0, 0, 0], tag: { role: 'H2', id: 2 } },
      { k: 'text', x: 0, y: 0, text: 'Sam', size: 9, color: [0, 0, 0], tag: { role: 'H1', id: 0 } },
      { k: 'text', x: 0, y: 0, text: 'goed', size: 9, color: [0, 0, 0], tag: { role: 'P', id: 3 } },
      { k: 'text', x: 0, y: 0, text: 'bezig', size: 9, color: [0, 0, 0], tag: { role: 'P', id: 3 } },
      { k: 'image', x: 0, y: 0, w: 5, h: 5, jpeg: new Uint8Array([1]), pxW: 1, pxH: 1, tag: { role: 'Figure', id: 4, alt: 'Logo' } },
      { k: 'image', x: 0, y: 0, w: 5, h: 5, jpeg: new Uint8Array([1]), pxW: 1, pxH: 1 },
    ])))
    expect(s).toContain('/MarkInfo << /Marked true >>')
    expect(s).toMatch(/\/StructTreeRoot \d+ 0 R/)
    expect(s).toContain('/StructParents 0')
    expect(s).toContain('/Tabs /S')
    expect(s).toContain('/S /Document')
    // Leesvolgorde volgt de id's: de H1 (naam in het midden) komt eerst, ook al staat ze later in de inhoud.
    const roles = [...s.matchAll(/\/Type \/StructElem \/S \/(\w+)/g)].map((m) => m[1])
    expect(roles).toEqual(['Document', 'H1', 'H2', 'P', 'Figure'])
    // Twee woorden van dezelfde alinea vormen één P met twee stukken inhoud.
    expect(s).toMatch(/\/S \/P [^\n]*\/MCID 2 >>[^\n]*\/MCID 3 >>/)
    expect(s.toLowerCase()).toContain(`/alt <feff${utf16('Logo')}>`)
    // Vlakken, lijnen en een afbeelding zonder beschrijving zijn opmaak (Artifact), geen inhoud.
    expect(s.match(/\/Artifact BMC/g)).toHaveLength(2)
    const start = Number(/startxref\n(\d+)/.exec(s)![1])
    const entries = [...s.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]))
    entries.forEach((off, i) => expect(s.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`))
  })
})

describe('sheetToPdf', () => {
  it('past het blad gecentreerd in het vlak', () => {
    const t = fitSheet({ x: 10, y: 10, w: 200, h: 100 }, 400, 100)
    expect(t.s).toBe(0.5)
    expect(t.dy).toBe(10 + 25)
  })
  it('leest paden van linkPath', () => {
    expect(parseLinkPath('M0 0 V10 H5')).toEqual([{ c: 'M', p: [0, 0] }, { c: 'L', p: [0, 10] }, { c: 'L', p: [5, 10] }])
    expect(parseLinkPath('M0 0 C1 2, 3 4, 5 6')[1]).toEqual({ c: 'C', p: [1, 2, 3, 4, 5, 6] })
  })
  it('leest kleuren en mengt dekking over wit', () => {
    expect(parseColor('rgb(255, 0, 0)')!.rgb).toEqual([1, 0, 0])
    expect(parseColor('rgba(0, 0, 0, 0.5)')!.rgb).toEqual([0.5, 0.5, 0.5])
    expect(parseColor('rgb(0 0 0 / 0)')).toBeNull()
    expect(parseColor('transparent')).toBeNull()
  })
  it('tekent een verbinding met pijlpunt uit de layout', () => {
    const layout: Layout = {
      boxes: { a: { x: 200, y: 0, w: 100, h: 50 } },
      center: { x: 0, y: 0, w: 100, h: 50 },
      width: 300, height: 50, frame: { minX: 0, minY: 0, maxX: 300, maxY: 50 },
      links: [{ from: '__center', to: 'a', sub: false, dir: 1 }],
    }
    const ops = linkOps(layout, { s: 1, dx: 0, dy: 0 })
    expect(ops.map((o) => o.k)).toEqual(['path', 'path'])
  })
})

describe('dossierPdf', () => {
  it('zet datum, versie, auteurs en paginanummer in de voettekst', () => {
    const texts = footerOps(842, 595, info, 1, 3).flatMap((o) => (o.k === 'text' ? [o.text] : [])).join('\n')
    expect(texts).toContain('Pagina 1 van 3')
    expect(texts).toMatch(/Gemaakt op .* om .*Versie van .* om /)
    expect(texts).toContain('Auteur(s): An, Bram')
  })
  it('meldt dat er geen auteur is', () => {
    expect(authorsLine([' '])).toBe('Auteur(s): niet ingevuld')
  })
  it('toont bij meer dan 4 auteurs er 4 en "en N anderen"', () => {
    expect(authorsLine(['a', 'b', 'c', 'd', 'e'])).toBe('Auteur(s): a, b, c, d en 1 andere')
    expect(authorsLine(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('Auteur(s): a, b, c, d en 3 anderen')
    expect(authorsLine(['a', 'b', 'c', 'd'])).toBe('Auteur(s): a, b, c, d')
  })
  it('geeft de pagina de verhouding van het papier, staand en liggend', () => {
    const land = latin1(buildDossierPdf({ w: 297, h: 210 }, [], info).bytes)
    const port = latin1(buildDossierPdf({ w: 210, h: 297 }, [], info).bytes)
    expect(land).toMatch(/MediaBox \[0 0 841\.89\d* 595\.27\d*\]/)
    expect(port).toMatch(/MediaBox \[0 0 595\.27\d* 841\.89\d*\]/)
  })
  it('past ook een blad ver buiten de automatische indeling', () => {
    const tr = dossierTransform({ w: 297, h: 210 }, 6000, 300, info)
    expect(tr.s * 6000).toBeLessThanOrEqual(842)
  })
  it('bevat de tekst als doorzoekbare tekst en geen externe verwijzingen', () => {
    const s = latin1(buildDossierPdf({ w: 297, h: 210 }, [{ k: 'text', x: 20, y: 40, text: 'Wonen', size: 12, color: [0, 0, 0] }], info).bytes)
    expect(s).toContain('(Wonen) Tj')
    expect(s).not.toMatch(/\/URI|\/Launch|\/JavaScript|https?:/)
  })

  // Review #28, punt 3: geen verborgen namen in de documenteigenschappen (ADR-0003 punt 9, B-22).
  it('zet geen namen van auteurs of cliënt in de documenteigenschappen', () => {
    const many = { ...info, name: 'Şeyma Peeters', authors: ['An', 'Bram', 'Cas', 'Dirk', 'Els', 'Fien', 'Gust'] }
    const { bytes } = buildDossierPdf({ w: 297, h: 210 }, [], many)
    const s = latin1(bytes)
    const dict = infoDict(s).toLowerCase()
    for (const n of [...many.authors, 'Şeyma', 'Peeters']) expect(dict).not.toContain(utf16(n))
    expect(dict).not.toContain('/author')
    expect(dict).toContain(`/title <feff${utf16('Gezinsplan')}>`)
    // Op het blad staan wel de naam en de eerste vier auteurs, zoals de gebruiker ze ziet.
    expect(s).toContain('Auteur\\(s\\): An, Bram, Cas, Dirk en 3 anderen')
    expect(s).not.toContain('Els')
  })
  it('meldt welke tekens vervangen zijn, ook in de voettekst', () => {
    const { replaced } = buildDossierPdf({ w: 297, h: 210 }, [{ k: 'text', x: 0, y: 0, text: 'Łukasz', size: 9, color: [0, 0, 0] }], { ...info, name: 'Şeyma' })
    expect(replaced).toEqual(['Ł', 'Ş'])
  })
  it('tagt de voettekst als inhoud en paginanummer en scheidingslijn als opmaak', () => {
    const ops = footerOps(842, 595, info, 1, 1, 10)
    const page = ops.find((o) => o.k === 'text' && o.text.startsWith('Pagina'))
    expect(page && 'tag' in page && page.tag).toBeFalsy()
    const tagged = ops.filter((o) => o.k === 'text' && o.tag)
    expect(new Set(tagged.map((o) => o.k === 'text' && o.tag!.id)).size).toBe(3)
    expect(tagged.every((o) => o.k === 'text' && o.tag!.id >= 10)).toBe(true)
  })
  it('kapt de voettekst af op de echte breedte van Helvetica', () => {
    const ops = footerOps(300, 300, { ...info, authors: ['W'.repeat(80)] }, 1, 1)
    for (const o of ops) if (o.k === 'text') expect(helveticaWidth(toWinAnsi(o.text), o.size, o.bold)).toBeLessThanOrEqual(300)
  })

  // Review #28: wie als auteur telt (voorstel): wie het plan bewerkte; opmerkingen tellen niet.
  it('telt alleen wie het plan bewerkte als auteur, niet wie een opmerking plaatste', () => {
    const history = [
      { by: 'An', at: 'x', summary: 'Plan bewerkt' },
      { by: 'Bonifatius', at: 'x', summary: 'Opmerking geplaatst' },
      { by: 'Casimir', at: 'x', summary: 'Opmerking opgelost' },
      { by: 'Dirkje', at: 'x', summary: 'Opmerking heropend' },
      { by: 'Elsbeth', at: 'x', summary: 'Opmerking verwijderd' },
      { by: null, at: 'x', summary: '5 oudere wijzigingen samengevat' },
      { by: 'Fientje', at: 'x', summary: 'Iets onbekends' },
    ]
    expect(editAuthors(history, 'Plan bewerkt')).toEqual(['An'])
    const { bytes } = buildDossierPdf({ w: 297, h: 210 }, [], { ...info, authors: editAuthors(history, 'Plan bewerkt') })
    const s = latin1(bytes)
    expect(s).toContain('Auteur\\(s\\): An')
    for (const n of ['Bonifatius', 'Casimir', 'Dirkje', 'Elsbeth', 'Fientje']) expect(s).not.toContain(n)
  })
  it('zet een waarde die op een e-mailadres lijkt nergens in de PDF', () => {
    expect(cleanAuthors(['an@voorbeeld.test', ' Bram ', 'x@y', 'Bram'])).toEqual(['Bram'])
    const { bytes } = buildDossierPdf({ w: 297, h: 210 }, [], { ...info, authors: ['an@voorbeeld.test', 'Bram'] })
    const s = latin1(bytes)
    expect(s).not.toContain('an@voorbeeld.test')
    expect(s.toLowerCase()).not.toContain(utf16('an@voorbeeld.test'))
    expect(s).not.toContain('@')
    expect(s).toContain('Auteur\\(s\\): Bram')
    const only = latin1(buildDossierPdf({ w: 297, h: 210 }, [], { ...info, authors: ['an@voorbeeld.test'] }).bytes)
    expect(only).toContain('niet ingevuld')
    expect(only).not.toContain('@')
  })
  it('laat de schrijver nooit een /Author met een e-mailadres zetten', () => {
    const base = { title: 'T', subject: 'S', creator: 'C', created: new Date(0), lang: 'nl-BE', pages: [{ width: 100, height: 100, ops: [] as Op[] }] }
    expect(infoDict(latin1(buildPdf({ ...base, author: 'an@voorbeeld.test' }))).toLowerCase()).not.toContain('/author')
    expect(infoDict(latin1(buildPdf({ ...base, author: 'An' }))).toLowerCase()).toContain('/author')
  })

  // Review #28: voettekst minstens 9 pt, niets afkappen.
  it('zet de voettekst op minstens 9 pt', () => {
    expect(FOOTER_SIZE).toBeGreaterThanOrEqual(9)
    for (const o of footerOps(842, 595, info, 1, 1)) if (o.k === 'text') expect(o.size).toBeGreaterThanOrEqual(9)
  })
  it('breekt de voettekst af in plaats van auteurs of datum af te kappen', () => {
    const long = ['Marie-Antoinette Vandenbroucke', 'Jean-Baptiste Vanderstraeten', 'Annelies Verhaeghe-Desmet', 'Christophe Vermeulen']
    const narrow = footerLayout(300, { ...info, authors: long })
    const text = narrow.lines.map((l) => l.text).join(' ')
    for (const n of long) for (const part of n.split(' ')) expect(text).toContain(part)
    expect(narrow.lines.filter((l) => l.block !== 0).some((l) => l.text.includes('…'))).toBe(false)
    expect(narrow.lines.filter((l) => l.block === 1).length).toBeGreaterThan(1)
    for (const l of narrow.lines) expect(helveticaWidth(toWinAnsi(l.text), FOOTER_SIZE, l.bold)).toBeLessThanOrEqual(narrow.width + 0.01)
    // De hoogte groeit mee, zodat het blad niet over de voettekst valt.
    expect(narrow.height).toBeGreaterThan(footerLayout(842, info).height)
    expect(dossierTransform({ w: 80, h: 80 }, 500, 500, { ...info, authors: long }).s).toBeLessThan(dossierTransform({ w: 80, h: 80 }, 500, 500, info).s)
  })
  it('breekt een te lang woord per teken, zonder tekst te verliezen', () => {
    const lines = wrapText('W'.repeat(80), 9, 100)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join('')).toBe('W'.repeat(80))
  })

  // Review #28: een woord in meerdere stukken blijft doorzoekbaar.
  it('zet een afgebroken woord als één stuk inhoud met het hele woord als ActualText', () => {
    const s = latin1(buildPdf(doc([{
      k: 'text', x: 10, y: 20, text: 'Dagbe', size: 10, color: [0, 0, 0], actualText: 'Dagbesteding',
      frags: [{ x: 10, y: 32, text: 'steding' }],
    }])))
    expect(s.toLowerCase()).toContain(`/actualtext <feff${utf16('Dagbesteding')}>`)
    expect(s).toContain('(Dagbe) Tj')
    expect(s).toContain('(steding) Tj')
    expect(s.match(/\/Span <</g)).toHaveLength(1)
  })
})
