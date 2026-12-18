import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { fixture } from '../../../../packages/core/src/testkit'
import { openText } from '../format/signaleringsplan'
import type { SignaleringsplanPayload } from '../format/types'
import { t } from '../i18n'
import { toonNaam } from '../edit/toonTeksten'
import { bouwDocx, itemRegels } from './docx'

/* #192: de OOXML-structuur van het Word-bestand. Of Word het zonder herstelmelding opent, test een mens. */

const plan = (naam: string): SignaleringsplanPayload => openText(fixture(`signaleringsplan/geldig/${naam}.binnenzak`).text).plan

async function leesDocx(p: SignaleringsplanPayload) {
  const blob = await bouwDocx(p)
  const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  const doc = strFromU8(zip['word/document.xml']!)
  // Tekst met XML-entiteiten teruggezet, zodat we op de echte tekst kunnen toetsen.
  const platte = [...doc.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]!.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")).join('\n')
  return { zip, doc, platte }
}

describe('bouwDocx', { timeout: 30_000 }, () => {
  it('maakt een geldig OPC-pakket met de verplichte onderdelen en goedgevormde XML', async () => {
    const { zip } = await leesDocx(plan('volledig'))
    for (const naam of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']) expect(zip[naam], naam).toBeDefined()
    for (const [naam, data] of Object.entries(zip).filter(([n]) => /\.(xml|rels)$/.test(n))) {
      const xml = new DOMParser().parseFromString(strFromU8(data), 'application/xml')
      expect(xml.getElementsByTagName('parsererror'), naam).toHaveLength(0)
    }
  })

  it.each(['minimaal', 'volledig', 'twaalf-fasen', 'verweesde-faseids', 'lege-naam-en-items'])('bevat alle fasen, items en contacten van %s', async (naam) => {
    const p = plan(naam)
    const { doc, platte } = await leesDocx(p)
    expect((doc.match(/<w:pStyle w:val="Heading2"\/>/g) ?? []).length).toBe(p.fasen.length + (p.contacten.length ? 1 : 0))
    for (const [i, f] of p.fasen.entries()) expect(platte).toContain(`${i + 1} · ${f.naam || toonNaam(f.toon)}`)
    const itemTeksten = p.fasen.flatMap((f) => [...f.signalen, ...f.doen, ...f.nietDoen, ...f.triggers]).flatMap((it) => itemRegels(it.html).flatMap((r) => r.stukken.map((s) => s.tekst.trim()).filter(Boolean)))
    for (const tekst of itemTeksten) expect(platte).toContain(tekst)
    for (const c of p.contacten) {
      expect(platte).toContain(c.rol)
      if (c.naam) expect(platte).toContain(c.naam)
      if (c.telefoon) expect(platte).toContain(c.telefoon)
    }
  })

  it('gebruikt echte koppen en een tabel met kopregel (semantiek)', async () => {
    const p = plan('volledig')
    const { doc, platte } = await leesDocx(p)
    expect(doc).toContain('<w:pStyle w:val="Heading1"/>')
    expect(doc).toContain('<w:pStyle w:val="Heading3"/>')
    expect(doc).toContain('<w:tblHeader')
    expect(p.contacten.length).toBeGreaterThan(0)
    expect(doc.match(/<w:tbl>/g)).toHaveLength(1)
    expect(doc.match(/<w:tr[ >]/g)).toHaveLength(p.contacten.length + 1)
    expect(platte).toContain(t('docx.contact.rol'))
  })

  it('zet de fasekleur ook als woorden in de kop (WCAG 1.4.1)', async () => {
    const p = plan('volledig')
    const { platte } = await leesDocx(p)
    for (const f of p.fasen) expect(platte).toContain(`(${toonNaam(f.toon)}, `)
  })

  it('zet geen naam in de documenteigenschappen', async () => {
    const p = plan('volledig')
    const { zip } = await leesDocx(p)
    const props = Object.entries(zip).filter(([n]) => n.startsWith('docProps/')).map(([, d]) => strFromU8(d)).join('')
    expect(props).not.toContain(p.kop.voornaam)
  })
})

describe('itemRegels', () => {
  it('behoudt vet, cursief, opsommingen en regeleinden uit de subset', () => {
    const r = itemRegels('<p>Een <strong>vet</strong> en <em>schuin</em><br>woord</p><ul><li>punt</li></ul>')
    expect(r).toHaveLength(2)
    expect(r[0]!.stukken.find((s) => s.tekst === 'vet')?.vet).toBe(true)
    expect(r[0]!.stukken.find((s) => s.tekst === 'schuin')?.cursief).toBe(true)
    expect(r[0]!.stukken.some((s) => s.breuk)).toBe(true)
    expect(r[1]).toMatchObject({ opsomming: true })
  })
  it('laat scripts en andere tags uit de tekst', () => {
    const tekst = itemRegels('<p>veilig<script>alert(1)</script><img src=x onerror=alert(1)></p>').flatMap((r) => r.stukken.map((s) => s.tekst)).join('')
    expect(tekst).toBe('veilig')
  })
})
