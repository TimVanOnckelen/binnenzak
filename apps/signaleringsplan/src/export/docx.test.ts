import { afterEach, describe, expect, it, vi } from 'vitest'
import { unzip as unzipSync, strFromU8 } from './leesZip'
import { fixture } from '../../../../packages/core/src/testkit'
import { openText } from '../format/signaleringsplan'
import type { SignaleringsplanPayload } from '../format/types'
import { t } from '../i18n'
import { toonNaam } from '../edit/toonTeksten'
import { STANDAARD_AFDRUK } from '../afdruk/papier'
import { bouwDocx, downloadBlob, DOWNLOAD_URL_LEVENSDUUR_MS, itemRegels, type DocxInstelling } from './docx'

/* #192: de OOXML-structuur van het Word-bestand. Of Word het zonder herstelmelding opent, test een mens. */

const plan = (naam: string): SignaleringsplanPayload => openText(fixture(`signaleringsplan/geldig/${naam}.binnenzak`).text).plan

const ALLES: DocxInstelling = { achternaam: true, contactgegevens: true }

async function leesDocx(p: SignaleringsplanPayload, instelling: DocxInstelling = ALLES) {
  const blob = await bouwDocx(p, instelling)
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

  it('laat standaard achternaam en naam/telefoon van contactpersonen weg, zoals de pdf (spec §5.3)', async () => {
    const p = plan('volledig')
    expect(p.kop.achternaam).toBeTruthy()
    expect(p.contacten.some((c) => c.naam)).toBe(true)
    expect(p.contacten.some((c) => c.telefoon)).toBe(true)
    const { doc, platte } = await leesDocx(p, { achternaam: STANDAARD_AFDRUK.achternaam, contactgegevens: STANDAARD_AFDRUK.contactgegevens })
    expect(platte).not.toContain(p.kop.achternaam!)
    for (const c of p.contacten) {
      expect(platte).toContain(c.rol)
      if (c.naam) expect(platte).not.toContain(c.naam)
      if (c.telefoon) expect(platte).not.toContain(c.telefoon)
    }
    // De kolommen zelf vallen weg, niet alleen hun inhoud.
    expect(platte).not.toContain(t('docx.contact.naam'))
    expect(platte).not.toContain(t('docx.contact.telefoon'))
    expect(doc.match(/<w:tr[ >]/g)).toHaveLength(p.contacten.length + 1)
  })

  it('zet achternaam en contactgegevens er alleen in na het vinkje, elk apart', async () => {
    const p = plan('volledig')
    const metNaam = (await leesDocx(p, { achternaam: true, contactgegevens: false })).platte
    expect(metNaam).toContain(`${p.kop.voornaam} ${p.kop.achternaam}`)
    for (const c of p.contacten) if (c.telefoon) expect(metNaam).not.toContain(c.telefoon)
    const metGegevens = (await leesDocx(p, { achternaam: false, contactgegevens: true })).platte
    expect(metGegevens).not.toContain(p.kop.achternaam!)
    for (const c of p.contacten) if (c.telefoon) expect(metGegevens).toContain(c.telefoon)
    expect(metGegevens).toContain(t('docx.contact.telefoon'))
  })

  it('behandelt een ontbrekende of rare vinkjeswaarde als uit (fail-closed)', async () => {
    const p = plan('volledig')
    const raar = { achternaam: 'ja', contactgegevens: undefined } as unknown as DocxInstelling
    const { platte } = await leesDocx(p, raar)
    expect(platte).not.toContain(p.kop.achternaam!)
    for (const c of p.contacten) if (c.telefoon) expect(platte).not.toContain(c.telefoon)
  })

  it('zet geen naam in de documenteigenschappen (ADR-0001)', async () => {
    const p = plan('volledig')
    const { zip } = await leesDocx(p)
    const delen = Object.entries(zip).filter(([n]) => n.startsWith('docProps/'))
    expect(delen.map(([n]) => n)).toEqual(expect.arrayContaining(['docProps/core.xml', 'docProps/app.xml']))
    const namen = [p.kop.voornaam, p.kop.achternaam, p.kop.opgesteldDoor, ...p.contacten.map((c) => c.naam)].filter((n): n is string => !!n)
    expect(namen.length).toBeGreaterThanOrEqual(4)
    for (const [deel, data] of delen) {
      const xml = strFromU8(data)
      for (const naam of namen) expect(xml, `${deel} bevat ${naam}`).not.toContain(naam)
    }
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

describe('downloadBlob', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  it('klikt het anker in de DOM en trekt de object-URL pas na een ruime marge in (Firefox, Safari)', () => {
    vi.useFakeTimers()
    URL.createObjectURL = vi.fn(() => 'blob:test')
    const intrek = vi.fn()
    URL.revokeObjectURL = intrek
    let inDom = false
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      inDom = this.isConnected
    })
    downloadBlob(new Blob(['x']), 'signaleringsplan.docx')
    expect(inDom).toBe(true)
    expect(document.querySelector('a[download]')).toBeNull()
    expect(DOWNLOAD_URL_LEVENSDUUR_MS).toBeGreaterThanOrEqual(30_000)
    vi.advanceTimersByTime(DOWNLOAD_URL_LEVENSDUUR_MS - 1)
    expect(intrek).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(intrek).toHaveBeenCalledWith('blob:test')
  })
})
