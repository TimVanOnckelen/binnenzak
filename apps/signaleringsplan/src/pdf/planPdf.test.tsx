import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { contentArea, textWidth, toWinAnsi } from '@binnenzak/export'
import { fixture } from '../../../../packages/core/src/testkit'
import { openText } from '../format/signaleringsplan'
import { LIJSTEN, type SignaleringsplanPayload } from '../format/types'
import { toonNaam } from '../edit/toonTeksten'
import { t } from '../i18n'
import { faseTitel, itemRegels, maakPlanPdf, pdfBestandsnaam, pdfPapier, planPaginas, STANDAARD_PDF, type PdfInstelling } from './planPdf'
import { PdfPaneel } from './PdfPaneel'

/* #184: de dossier-PDF van het plan. Tests op de geëxtraheerde tekst van de PDF. */

const geopend = openText(fixture('signaleringsplan/geldig/volledig.binnenzak').text)
const plan = geopend.plan
const meta = geopend.meta
const NOW = new Date(2026, 11, 18, 10, 15)
const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b)

/** De tekst zoals een PDF-lezer ze haalt: de `Tj`-regels in leesvolgorde van de content stream. */
function tekstUit(bytes: Uint8Array): string[] {
  const uit: string[] = []
  for (const m of latin1(bytes).matchAll(/^\((.*)\) Tj$/gm)) {
    uit.push(m[1].replace(/\\([0-7]{3}|.)/g, (_x, c: string) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : c)))
  }
  return uit
}
const alsPdfTekst = (s: string) => latin1(toWinAnsi(s))
const norm = (s: string) => s.replace(/\s+/g, ' ')

function metGeschiedenis(by: (string | null)[]) {
  const history = by.map((b, i) => ({ by: b, at: `2026-12-1${i + 1}T10:00:00.000Z`, summary: t('geschiedenis.bewerkt') }))
  return { ...meta, envelope: { ...meta.envelope, history } } as typeof meta
}

describe('inhoud van de dossier-PDF (fixture volledig)', () => {
  const { bytes } = maakPlanPdf({ plan, meta, instelling: STANDAARD_PDF, now: NOW })
  const tekst = norm(tekstUit(bytes).join(' '))

  it('bevat alle tekst van het plan', () => {
    expect(tekst).toContain(alsPdfTekst('Robin Fictief'))
    for (const fase of plan.fasen) {
      if (fase.omschrijving) expect(tekst).toContain(norm(alsPdfTekst(fase.omschrijving)))
      for (const lijst of LIJSTEN) for (const item of fase[lijst]) for (const r of itemRegels(item.html)) expect(tekst).toContain(norm(alsPdfTekst(r.tekst)))
    }
    for (const c of plan.contacten.filter((x) => x.faseIds.some((id) => plan.fasen.some((f) => f.id === id)))) {
      expect(tekst).toContain(alsPdfTekst(c.rol))
      if (c.naam) expect(tekst).toContain(norm(alsPdfTekst(c.naam)))
      if (c.telefoon) expect(tekst).toContain(c.telefoon)
      if (c.wanneer) expect(tekst).toContain(norm(alsPdfTekst(c.wanneer)))
    }
    expect(tekst).toContain('Team Vlinder')
  })

  it('heeft kop, datum, versie, auteurs volgens B-57 en een paginanummer', () => {
    expect(tekst).toContain('Robin Fictief \u00b7 Signaleringsplan')
    expect(tekst).toContain('Gemaakt op 18/12/2026 om 10:15')
    expect(tekst).toMatch(/Versie van \d{2}\/\d{2}\/\d{4} om \d{2}:\d{2}/)
    expect(tekst).toContain('Auteur(s): Fictieve begeleider')
    expect(tekst).toMatch(/Pagina 1 van \d+/)
  })

  it('noemt de toon niet dubbel als de fase zo heet', () => {
    expect(faseTitel(1, { ...plan.fasen[0], naam: 'Groen', toon: 'groen' })).toBe('1 \u00b7 Groen')
    expect(faseTitel(2, { ...plan.fasen[0], naam: 'Rustig', toon: 'groen' })).toBe('2 \u00b7 Rustig (Groen)')
    expect(faseTitel(3, { ...plan.fasen[0], naam: '', toon: 'rood' })).toBe('3 \u00b7 Rood')
  })

  it('zet elke fase met naam en toon in woorden, zodat kleur niet nodig is', () => {
    plan.fasen.forEach((fase, i) => {
      expect(tekst).toContain(alsPdfTekst(faseTitel(i + 1, fase)))
      expect(tekst).toContain(toonNaam(fase.toon))
    })
  })

  it('is vectortekst: geen afbeelding, geen raster', () => {
    const s = latin1(bytes)
    expect(s).not.toMatch(/\/Subtype \/Image/)
    expect(s).not.toContain('/XObject')
    expect(s).not.toContain('DCTDecode')
    expect(s).toContain('Tj')
  })

  it('zet geen naam in de documenteigenschappen', () => {
    const s = latin1(bytes)
    const id = /\/Info (\d+) 0 R/.exec(s)![1]
    const info = new RegExp(`\n${id} 0 obj\n([\\s\\S]*?)\nendobj`).exec(s)![1]
    expect(info).not.toMatch(/\/Author/)
    const hex = (x: string) => [...x].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')
    for (const naam of ['Robin', 'Fictief', 'Fictieve begeleider', 'Team Vlinder']) expect(info.toLowerCase()).not.toContain(hex(naam))
    expect(info.toLowerCase()).toContain(hex('Signaleringsplan'))
  })

  it('laat de achternaam en contactgegevens weg als de vinkjes uit staan', () => {
    const minder = norm(tekstUit(maakPlanPdf({ plan, meta, instelling: { ...STANDAARD_PDF, achternaam: false, contactgegevens: false }, now: NOW }).bytes).join(' '))
    expect(minder).not.toContain('Fictief')
    for (const c of plan.contacten) {
      if (c.telefoon) expect(minder).not.toContain(c.telefoon)
    }
  })
})

describe('voettekst en privacy', () => {
  it('zet een e-mailadres nooit in de PDF of de metadata', () => {
    const { bytes } = maakPlanPdf({ plan, meta: metGeschiedenis(['an@voorbeeld.test', 'Bram', null, 'Sara']), instelling: STANDAARD_PDF, now: NOW })
    const s = latin1(bytes)
    expect(s).not.toContain('@')
    expect(s).not.toContain('voorbeeld.test')
    expect(norm(tekstUit(bytes).join(' '))).toContain('Auteur(s): Bram, Sara')
  })

  it('gebruikt minstens 9 pt overal en kapt de voettekst niet af', () => {
    const lange = ['Hanne-Marie Vandenbroucke-Vanderstraeten', 'Jean-Baptiste Vanderlinden-De Cooman', 'Alexandra Wilhelmina Vanhoutte', 'Bram Peeters']
    const { bytes } = maakPlanPdf({ plan, meta: metGeschiedenis(lange), instelling: { ...STANDAARD_PDF, papier: 'A4', richting: 'portrait' }, now: NOW })
    const s = latin1(bytes)
    for (const m of s.matchAll(/\/F\d ([\d.]+) Tf/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(9)
    const tekst = norm(tekstUit(bytes).join(' '))
    for (const naam of lange) for (const woord of naam.split(' ')) expect(tekst).toContain(woord)
    expect(tekst).not.toContain('\u2026')
    // Elke regel past binnen de paginabreedte (A4 staand = 595 pt, marge 8 mm).
    for (const regel of tekstUit(bytes)) expect(textWidth(regel, 9)).toBeLessThanOrEqual(595.28 - 2 * 22.68)
  })

  it('zet meer dan 4 auteurs om in "en N anderen"', () => {
    const { bytes } = maakPlanPdf({ plan, meta: metGeschiedenis(['A', 'B', 'C', 'D', 'E', 'F']), instelling: STANDAARD_PDF, now: NOW })
    expect(norm(tekstUit(bytes).join(' '))).toContain('A, B, C, D en 2 anderen')
  })
})

describe('meerdere pagina\'s en papier', () => {
  const groot: SignaleringsplanPayload = {
    ...plan,
    fasen: plan.fasen.map((f, i) => ({
      ...f,
      signalen: Array.from({ length: 30 }, (_, k) => ({ id: `${f.id}-s${k}`, html: `<p>Signaal ${i}-${k} met een wat langere zin zodat de regel afgebroken moet worden op de pagina</p>` })),
    })),
  }
  it('nummert elke pagina "Pagina n van N" en verliest geen tekst', () => {
    const { bytes, paginas } = maakPlanPdf({ plan: groot, meta, instelling: STANDAARD_PDF, now: NOW })
    expect(paginas).toBeGreaterThan(1)
    const tekst = norm(tekstUit(bytes).join(' '))
    for (let n = 1; n <= paginas; n++) expect(tekst).toContain(`Pagina ${n} van ${paginas}`)
    expect(tekst).toContain('Signaal 0-0 met')
    expect(tekst).toContain(`Signaal ${plan.fasen.length - 1}-29 met`)
    expect(latin1(bytes).match(/\/Type \/Page\b(?!s)/g)).toHaveLength(paginas)
  })
  it.each([
    ['A4', 'landscape', 841.89, 595.28],
    ['A4', 'portrait', 595.28, 841.89],
    ['A3', 'landscape', 1190.55, 841.89],
    ['A3', 'portrait', 841.89, 1190.55],
  ] as const)('maakt %s %s op het juiste papier', (papier, richting, w, h) => {
    const { bytes } = maakPlanPdf({ plan, meta, instelling: { ...STANDAARD_PDF, papier, richting }, now: NOW })
    const m = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(latin1(bytes))!
    expect(Number(m[1])).toBeCloseTo(w, 0)
    expect(Number(m[2])).toBeCloseTo(h, 0)
  })
  it('gebruikt op A3 een grotere letter dan op A4, nooit onder het minimum', () => {
    const grootte = (i: PdfInstelling) => planPaginas(plan, i, { name: 'x', created: NOW, version: NOW, authors: [] }).flat().flatMap((o) => (o.k === 'text' ? [o.size] : []))
    expect(Math.min(...grootte({ ...STANDAARD_PDF, papier: 'A4' }))).toBeGreaterThanOrEqual(10)
    expect(Math.min(...grootte({ ...STANDAARD_PDF, papier: 'A3' }))).toBeGreaterThanOrEqual(14)
  })
})

describe('bolletjes in de dossier-PDF', () => {
  it('geeft één bolletje per item, ook als een item meerdere regels heeft', () => {
    const basis = plan.fasen[0]
    const item = (id: string, html: string) => ({ id, html }) as (typeof basis.signalen)[number]
    const eigen = {
      ...plan,
      fasen: [{ ...basis, signalen: [item('a', '<p>Trekt zich terug<br>en wordt stil</p>'), item('b', '<p>Weigert eten</p>')], doen: [], nietDoen: [], triggers: [] }],
      contacten: [],
    } as unknown as typeof plan
    const ops = planPaginas(eigen, STANDAARD_PDF, { name: 'X', created: NOW, version: NOW, authors: [] }).flat()
    const bolletjes = ops.filter((o) => o.k === 'text' && o.text === '\u2022')
    expect(bolletjes).toHaveLength(2)
  })
})

describe('opsommingen binnen een item in de dossier-PDF', () => {
  const bolletjes = (html: string) => {
    const basis = plan.fasen[0]
    const eigen = { ...plan, fasen: [{ ...basis, signalen: [{ id: 'a', html }], doen: [], nietDoen: [], triggers: [] }], contacten: [] } as unknown as typeof plan
    return planPaginas(eigen, STANDAARD_PDF, { name: 'X', created: NOW, version: NOW, authors: [] }).flat().filter((o) => o.k === 'text' && o.text === '\u2022')
  }
  it('geeft elk punt van een opsomming een eigen bolletje', () => {
    expect(bolletjes('<ul><li>melk</li><li>brood</li></ul>')).toHaveLength(2)
  })
  it('zet de bolletjes van een opsomming onder gewone tekst een niveau dieper', () => {
    const b = bolletjes('<p>Koopt in</p><ul><li>melk</li><li>brood</li></ul>') as { x: number }[]
    expect(b).toHaveLength(3)
    expect(b[1].x).toBeGreaterThan(b[0].x)
    expect(b[2].x).toBe(b[1].x)
  })
})

describe('afbreken van vette tekst', () => {
  it('houdt een lange fasenaam in hoofdletters binnen de marge', () => {
    const basis = plan.fasen[0]
    const naam = 'ACUTE CRISIS MET ONMIDDELLIJKE ACTIE WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW MMMMMMMMMMMMMMMMMMMM'
    const eigen = { ...plan, fasen: [{ ...basis, naam, signalen: [], doen: [], nietDoen: [], triggers: [] }], contacten: [] } as unknown as typeof plan
    const info = { name: 'X', created: NOW, version: NOW, authors: [] }
    for (const papier of ['A4', 'A3'] as const) {
      const i = { ...STANDAARD_PDF, papier, richting: 'portrait' as const }
      const mm = pdfPapier(papier, 'portrait')
      const area = contentArea(mm, info, 'pdf.kopSignaleringsplan')
      const tekst = planPaginas(eigen, i, info).flat().filter((o) => o.k === 'text' && o.bold && o.text.includes('W'))
      expect(tekst.length).toBeGreaterThan(1)
      for (const o of tekst) if (o.k === 'text') expect(o.x + textWidth(o.text, o.size, true)).toBeLessThanOrEqual(area.x + area.w + 0.01)
    }
  })
})

describe('opgesteldDoor in de dossier-PDF', () => {
  const metNaam = { ...plan, kop: { ...plan.kop, opgesteldDoor: 'Jan Janssens' } }
  it('toont en verbergt de vrije tekst met een eigen vinkje, los van de achternaam', () => {
    const tekst = (i: PdfInstelling) => norm(tekstUit(maakPlanPdf({ plan: metNaam, meta, instelling: i, now: NOW }).bytes).join(' '))
    expect(tekst(STANDAARD_PDF)).toContain('Jan Janssens')
    expect(tekst({ ...STANDAARD_PDF, achternaam: false })).toContain('Jan Janssens')
    expect(tekst({ ...STANDAARD_PDF, opgesteldDoor: false })).not.toContain('Jan Janssens')
  })
})

describe('itemRegels', () => {
  it('maakt van opmaak gewone regels en van een opsomming opsommingsregels', () => {
    expect(itemRegels('<p>Een <strong>vet</strong> woord<br>tweede regel</p><ul><li><p>punt</p></li></ul>')).toEqual([
      { tekst: 'Een vet woord', opsomming: false },
      { tekst: 'tweede regel', opsomming: false },
      { tekst: 'punt', opsomming: true },
    ])
  })
  it('laat nooit markup of script door', () => {
    expect(itemRegels('<p>a<script>alert(1)</script><img src="https://x.test/a.png"></p>').map((r) => r.tekst).join('')).not.toMatch(/[<>]/)
  })
})

describe('bestandsnaam', () => {
  it('gebruikt de voornaam, behalve op een gedeeld toestel of bij een versleutelde herkomst', () => {
    expect(pdfBestandsnaam('Robin', false)).toBe('Robin-signaleringsplan.pdf')
    expect(pdfBestandsnaam('Robin', true)).toBe('signaleringsplan.pdf')
    expect(pdfBestandsnaam('  ', false)).toBe('signaleringsplan.pdf')
    expect(pdfBestandsnaam('../Rob/in', false)).toBe('Rob-in-signaleringsplan.pdf')
  })
})

describe('de export in het venster', () => {
  let root: Root | undefined
  let host: HTMLElement
  beforeAll(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  })
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
  })
  afterEach(() => {
    act(() => root?.unmount())
    root = undefined
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
  function toon(opts: { shared?: boolean; versleuteld?: boolean; meldingen: [string, string][]; metaIn?: typeof meta; planIn?: SignaleringsplanPayload }) {
    root = createRoot(host)
    act(() =>
      root!.render(
        <PdfPaneel plan={opts.planIn ?? plan} meta={opts.metaIn ?? meta} versleuteldeHerkomst={opts.versleuteld ?? false} shared={opts.shared ?? false} melding={(tone, tekst) => opts.meldingen.push([tone, tekst])} onSluiten={() => {}} />,
      ),
    )
  }
  const knop = (tekst: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === tekst)!
  const klik = (el: Element) => act(() => (el as HTMLElement).click())
  function opsporen() {
    const netwerk = { fetch: vi.fn(), xhr: vi.fn(), beacon: vi.fn(), ws: vi.fn() }
    vi.stubGlobal('fetch', netwerk.fetch)
    vi.stubGlobal('XMLHttpRequest', netwerk.xhr)
    vi.stubGlobal('WebSocket', netwerk.ws)
    Object.defineProperty(navigator, 'sendBeacon', { value: netwerk.beacon, configurable: true })
    const bestanden: { naam: string; type: string }[] = []
    URL.createObjectURL = vi.fn((b: Blob) => {
      bestanden.push({ naam: '', type: b.type })
      return 'blob:test'
    })
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      bestanden[bestanden.length - 1].naam = this.download
    })
    return { netwerk, bestanden }
  }

  it('maakt de PDF zonder netwerkverzoek en meldt het resultaat', () => {
    const { netwerk, bestanden } = opsporen()
    const meldingen: [string, string][] = []
    toon({ meldingen })
    klik(knop(t('pdf.maken')))
    expect(bestanden).toEqual([{ naam: 'Robin-signaleringsplan.pdf', type: 'application/pdf' }])
    expect(meldingen).toEqual([['info', t('pdf.klaar')]])
    for (const f of Object.values(netwerk)) expect(f).not.toHaveBeenCalled()
  })

  it('werkt in de modus shared na de waarschuwing, met een neutrale bestandsnaam en zonder netwerk', () => {
    const { netwerk, bestanden } = opsporen()
    const meldingen: [string, string][] = []
    toon({ shared: true, meldingen })
    klik(knop(t('pdf.maken')))
    expect(bestanden).toHaveLength(0)
    const dlg = document.querySelector('dialog')!
    expect(document.getElementById(dlg.getAttribute('aria-labelledby')!)?.textContent).toBe(t('download.sharedTitel'))
    expect(document.getElementById(dlg.getAttribute('aria-describedby')!)?.textContent).toBe(t('download.sharedTekst'))
    // De knoppen van spec §5.4 (#188): "Toch downloaden" en "Annuleren".
    expect(knop(t('editor.annuleren'))).toBeTruthy()
    klik(knop(t('download.tochDownloaden')))
    expect(bestanden).toEqual([{ naam: 'signaleringsplan.pdf', type: 'application/pdf' }])
    expect(meldingen).toEqual([['info', t('pdf.klaar')]])
    for (const f of Object.values(netwerk)) expect(f).not.toHaveBeenCalled()
  })

  it('schrijft niets naar de opslag', () => {
    opsporen()
    const sets = [vi.spyOn(Storage.prototype, 'setItem'), vi.spyOn(Storage.prototype, 'removeItem')]
    toon({ meldingen: [] })
    klik(knop(t('pdf.maken')))
    for (const s of sets) expect(s).not.toHaveBeenCalled()
  })

  it('maakt geen PDF als de bevestiging voor een versleutelde herkomst geweigerd wordt', () => {
    const { bestanden } = opsporen()
    const confirm = vi.spyOn(window, 'confirm')
    toon({ versleuteld: true, meldingen: [] })
    klik(knop(t('pdf.maken')))
    const dlg = document.querySelector('dialog')!
    expect(document.getElementById(dlg.getAttribute('aria-describedby')!)?.textContent).toBe(t('versleuteling.passphraseSavePlainConfirm'))
    expect(knop(t('pdf.tochDownloaden'))).toBeTruthy()
    klik([...dlg.querySelectorAll('button')].find((b) => b.textContent === t('editor.annuleren'))!)
    expect(bestanden).toHaveLength(0)
    expect(confirm).not.toHaveBeenCalled()
  })
  it('maakt na bevestigen de PDF van een versleutelde herkomst met een neutrale naam', () => {
    const { bestanden } = opsporen()
    toon({ versleuteld: true, meldingen: [] })
    klik(knop(t('pdf.maken')))
    klik(knop(t('pdf.tochDownloaden')))
    expect(bestanden).toEqual([{ naam: 'signaleringsplan.pdf', type: 'application/pdf' }])
  })

  it('geeft een vaste foutmelding zonder inhoud als het maken mislukt', () => {
    opsporen()
    URL.createObjectURL = vi.fn(() => {
      throw new Error('Robin Fictief')
    })
    const meldingen: [string, string][] = []
    toon({ meldingen })
    klik(knop(t('pdf.maken')))
    expect(meldingen).toEqual([['error', t('pdf.mislukt')]])
  })

  it('waarschuwt als tekens vervangen zijn', () => {
    opsporen()
    const meldingen: [string, string][] = []
    toon({ meldingen, planIn: { ...plan, kop: { ...plan.kop, voornaam: 'Şeyma' } } })
    klik(knop(t('pdf.maken')))
    expect(meldingen).toEqual([['warning', t('pdf.klaarVervangen')]])
  })

  it('heeft de vinkjes standaard aan en onthoudt ze niet', () => {
    toon({ meldingen: [] })
    const veld = (l: string) => [...document.querySelectorAll('label')].find((x) => x.textContent?.includes(l))!.querySelector('input')!
    expect(veld(t('pdf.achternaam')).checked).toBe(true)
    expect(veld(t('pdf.opgesteldDoor')).checked).toBe(true)
    klik(veld(t('pdf.achternaam')))
    expect(veld(t('pdf.achternaam')).checked).toBe(false)
    act(() => root!.unmount())
    toon({ meldingen: [] })
    expect(veld(t('pdf.achternaam')).checked).toBe(true)
  })
})
