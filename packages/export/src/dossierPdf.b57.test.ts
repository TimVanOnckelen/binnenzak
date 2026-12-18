import { describe, expect, it } from 'vitest'
import { buildDossierPdf, footerOps, FOOTER_SIZE, type DossierInfo } from './dossierPdf'
import { configureExportTexts, exportNlBE } from './exportTexts'
import type { Op } from './pdfWriter'

// B-57 en de vaste inhoud van de PDF (#173), in het pakket zelf getest, los van de app.
const info: DossierInfo = {
  name: 'Sam',
  created: new Date(2026, 11, 1, 9, 5),
  version: new Date(2026, 11, 14, 16, 30),
  authors: ['An', 'Bram', 'an@voorbeeld.test'],
}
const sheet: Op[] = [{ k: 'text', x: 40, y: 60, text: 'Wonen', size: 12, color: [0, 0, 0], tag: { role: 'H1', id: 0 } }]
const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b)

describe('voettekst van de dossier-PDF', () => {
  it('geeft voor een vaste fixture dezelfde regels en maar één pagina', () => {
    const texts = footerOps(595, 842, info, 1, 1).flatMap((o) => (o.k === 'text' ? [o.text] : []))
    expect(texts).toEqual(['Sam \u00b7 Gezinsplan', 'Gemaakt op 01/12/2026 om 09:05 \u00b7 Versie van 14/12/2026 om 16:30', 'Auteur(s): An, Bram', 'Pagina 1 van 1'])
    const s = latin1(buildDossierPdf({ w: 210, h: 297 }, sheet, info).bytes)
    expect(s.match(/\/Type \/Page\b(?!s)/g)).toHaveLength(1)
  })

  it('zet geen e-mailadres in voettekst of metadata en gebruikt minstens 9 pt', () => {
    const ops = footerOps(595, 842, info, 1, 1)
    for (const o of ops) if (o.k === 'text') expect(o.size).toBeGreaterThanOrEqual(9)
    expect(FOOTER_SIZE).toBeGreaterThanOrEqual(9)
    const s = latin1(buildDossierPdf({ w: 210, h: 297 }, sheet, info).bytes)
    expect(s).not.toContain('@')
    expect(s).not.toMatch(/\/Author/i)
  })

  it('gebruikt de teksten van de app als die ze aanreikt', () => {
    configureExportTexts({ t: (k) => `<${k}>`, formatDate: () => 'd', formatTime: () => 't' })
    try {
      const texts = footerOps(595, 842, info, 1, 1).flatMap((o) => (o.k === 'text' ? [o.text] : []))
      expect(texts).toContain('<pdf.auteurs>')
    } finally {
      configureExportTexts({
        t: (k, p) => (exportNlBE[k] ?? k).replace(/\{(\w+)\}/g, (m, n: string) => (p && n in p ? String(p[n]) : m)),
        formatDate: (d) => new Intl.DateTimeFormat('nl-BE', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d),
        formatTime: (d) => new Intl.DateTimeFormat('nl-BE', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d),
      })
    }
  })
})
