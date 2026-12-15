import { describe, expect, it } from 'vitest'
import { buildPdf, toWinAnsi } from './pdfWriter'
import { authorsLine, buildDossierPdf, dossierTransform, footerOps } from './dossierPdf'
import { fitSheet, linkOps, parseColor, parseLinkPath } from './sheetToPdf'
import type { Layout } from '../components/mindmapLayout'

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b)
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
  it('kapt een lange auteurslijst af', () => {
    expect(authorsLine(['a', 'b', 'c', 'd', 'e'])).toContain('…')
  })
  it('geeft de pagina de verhouding van het papier, staand en liggend', () => {
    const land = latin1(buildDossierPdf({ w: 297, h: 210 }, [], info))
    const port = latin1(buildDossierPdf({ w: 210, h: 297 }, [], info))
    expect(land).toMatch(/MediaBox \[0 0 841\.89\d* 595\.27\d*\]/)
    expect(port).toMatch(/MediaBox \[0 0 595\.27\d* 841\.89\d*\]/)
  })
  it('past ook een blad ver buiten de automatische indeling', () => {
    const tr = dossierTransform({ w: 297, h: 210 }, 6000, 300)
    expect(tr.s * 6000).toBeLessThanOrEqual(842)
  })
  it('bevat de tekst als doorzoekbare tekst en geen externe verwijzingen', () => {
    const s = latin1(buildDossierPdf({ w: 297, h: 210 }, [{ k: 'text', x: 20, y: 40, text: 'Wonen', size: 12, color: [0, 0, 0] }], info))
    expect(s).toContain('(Wonen) Tj')
    expect(s).not.toMatch(/\/URI|\/Launch|\/JavaScript|https?:/)
  })
})
