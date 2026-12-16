// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { beeldVanWeergave, EXPORT_KLASSE, ExportMisluktFout, exporteerWeergave, MAX_CANVAS_PIXELS, MAX_CANVAS_ZIJDE, pngPixelRatio } from './exportWeergave'
import { BoomView } from '../components/BoomView'
import { TabelView } from '../components/TabelView'
import { KaartenView } from '../components/KaartenView'
import { LevenswielView } from '../components/LevenswielView'
import { maakDomRender } from '../components/weergaven.test-hulp'
import { emptyPlan, newAspect } from '../model'
import type { FamilyPlan } from '../types'
import type { ViewProps } from './registry'

type Opts = { pixelRatio?: number; backgroundColor?: string; filter?: (n: Node) => boolean; fontEmbedCSS?: string; width?: number; height?: number }
type Gezien = { opts: Opts; klasse: string; tekst: string }
const { toPng, toSvg, gezien } = vi.hoisted(() => ({ toPng: vi.fn(), toSvg: vi.fn(), gezien: [] as unknown[] }))
const maak = (data: string) => async (node: HTMLElement, opts: Opts) => {
  gezien.push({ opts, klasse: node.className, tekst: node.textContent ?? '' } satisfies Gezien)
  return data
}
toPng.mockImplementation(maak('data:image/png;base64,x'))
toSvg.mockImplementation(maak('data:image/svg+xml;charset=utf-8,x'))
vi.mock('html-to-image', () => ({ toPng, toSvg }))

// #161, spec weergaven.md §9: de beeldexport van de nieuwe weergaven is gedeeld, zonder bediening, volledig en licht.
const render = maakDomRender()
const plan = (n: number): FamilyPlan => {
  const p = emptyPlan()
  p.familyMember.name = 'Sam'
  p.aspects = Array.from({ length: n }, (_, i) => newAspect(`Onderdeel ${i + 1}`, '#45B7D1', [`<p><strong>Doel:</strong> doel ${i + 1}</p>`]))
  return p
}
const weergaven: [string, (p: ViewProps) => React.ReactNode][] = [
  ['Boom', (p) => <BoomView {...p} />],
  ['Tabel', (p) => <TabelView {...p} />],
  ['Kaarten', (p) => <KaartenView {...p} />],
  ['Levenswiel', (p) => <LevenswielView {...p} />],
]
const toon = (maakNode: (p: ViewProps) => React.ReactNode, p: FamilyPlan) => {
  const host = render(maakNode({ plan: p, pageSize: 'A4', orientation: 'portrait' }))
  return host.querySelector<HTMLElement>('.view-pane')!
}

afterEach(() => {
  gezien.length = 0
  document.documentElement.removeAttribute('data-theme')
  vi.unstubAllGlobals()
})

describe('beeldexport van een weergave', () => {
  for (const [naam, maakNode] of weergaven) {
    for (const formaat of ['png', 'svg'] as const) {
      it(`${naam}: ${formaat.toUpperCase()} laat knoppen en de weergavekeuze weg, zonder netwerkverzoek`, async () => {
        const fetchSpy = vi.fn()
        vi.stubGlobal('fetch', fetchSpy)
        const node = toon(maakNode, plan(6))
        // De weergavekeuze en knoppen zouden in het vlak kunnen staan: voeg ze toe om het filter te bewijzen.
        node.insertAdjacentHTML('beforeend', '<div class="view-switch"><button>Boom</button></div><select></select>')
        expect(await beeldVanWeergave(node, formaat)).toMatch(/^data:image\//)
        const { opts, klasse } = gezien[0] as Gezien
        expect(klasse).toContain(EXPORT_KLASSE)
        expect(node.classList.contains(EXPORT_KLASSE)).toBe(false)
        const doorgelaten = [...node.querySelectorAll('*')].filter((e) => opts.filter!(e))
        expect(doorgelaten.filter((e) => e.matches('button, select, input, .view-switch, .wiel-knop'))).toEqual([])
        expect(opts.filter!(node)).toBe(true) // het vlak zelf wel
        expect(opts.fontEmbedCSS).toContain('url(data:font/woff2;base64,')
        expect(fetchSpy).not.toHaveBeenCalled()
      })
    }
  }

  it('Tabel: een plan met 20 onderdelen wordt volledig geëxporteerd, tot en met de laatste rij', async () => {
    const node = toon(weergaven[1][1], plan(20))
    expect(node.querySelectorAll('tbody tr')).toHaveLength(20)
    await beeldVanWeergave(node, 'png')
    const { tekst } = gezien[0] as Gezien
    expect(tekst).toContain('Onderdeel 20')
    expect(tekst).toContain('doel 20')
  })

  it('geeft de afmetingen van de volledige inhoud mee, niet die van het scherm', async () => {
    const node = toon(weergaven[1][1], plan(20))
    Object.defineProperty(node, 'scrollWidth', { value: 2400, configurable: true })
    Object.defineProperty(node, 'scrollHeight', { value: 3100, configurable: true })
    await beeldVanWeergave(node, 'svg')
    expect((gezien[0] as Gezien).opts).toMatchObject({ width: 2400, height: 3100 })
  })

  it('heeft een lichte achtergrond, ook in het donkere thema', async () => {
    document.documentElement.dataset.theme = 'dark'
    for (const [, maakNode] of weergaven) {
      const node = toon(maakNode, plan(3))
      for (const formaat of ['png', 'svg'] as const) await beeldVanWeergave(node, formaat)
    }
    expect(gezien).toHaveLength(8)
    for (const g of gezien as Gezien[]) expect(g.opts.backgroundColor).toBe('#ffffff')
  })

  it('downloadt als bestand met de juiste extensie', async () => {
    const namen: string[] = []
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      namen.push(this.download)
    }
    await exporteerWeergave(toon(weergaven[2][1], plan(2)), 'svg', 'Sam-gezinsplan')
    await exporteerWeergave(toon(weergaven[2][1], plan(2)), 'png', 'Sam-gezinsplan')
    expect(namen).toEqual(['Sam-gezinsplan.svg', 'Sam-gezinsplan.png'])
  })

  it('begrenst de PNG op de canvasgrootte van Safari en iOS, ook voor een hoge tabel', async () => {
    // Het scenario uit de review: 900 x 5000 px gaf bij ratio 3 een canvas van ongeveer 40 miljoen pixels.
    const node = toon(weergaven[1][1], plan(20))
    Object.defineProperty(node, 'scrollWidth', { value: 900, configurable: true })
    Object.defineProperty(node, 'scrollHeight', { value: 5000, configurable: true })
    await beeldVanWeergave(node, 'png')
    const ratio = (gezien[0] as Gezien).opts.pixelRatio!
    expect(900 * ratio * (5000 * ratio)).toBeLessThanOrEqual(MAX_CANVAS_PIXELS)
    expect(ratio).toBeGreaterThan(0)
  })

  it('pngPixelRatio: 300 dpi en hoogstens 3x voor een klein vlak, binnen de grenzen voor een groot vlak', () => {
    expect(pngPixelRatio(400, 300)).toBe(3)
    expect(pngPixelRatio(2480, 1000)).toBeCloseTo(1, 2)
    for (const [w, h] of [[900, 5000], [800, 30000], [20000, 500], [3000, 3000]]) {
      const r = pngPixelRatio(w, h)
      expect(w * r * h * r, `${w}x${h}`).toBeLessThanOrEqual(MAX_CANVAS_PIXELS)
      expect(Math.max(w, h) * r, `${w}x${h}`).toBeLessThanOrEqual(MAX_CANVAS_ZIJDE)
    }
    expect(pngPixelRatio(0, 0)).toBe(2)
  })

  it('meldt een mislukte export in plaats van een leeg bestand te downloaden', async () => {
    const namen: string[] = []
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      namen.push(this.download)
    }
    for (const [formaat, mock, leeg] of [['png', toPng, 'data:,'], ['svg', toSvg, ''], ['png', toPng, 'data:image/png;base64,']] as const) {
      mock.mockImplementationOnce(async () => leeg)
      const node = toon(weergaven[1][1], plan(2))
      await expect(exporteerWeergave(node, formaat, 'Sam-gezinsplan')).rejects.toBeInstanceOf(ExportMisluktFout)
      // De tijdelijke exportklasse verdwijnt ook na een fout.
      expect(node.classList.contains(EXPORT_KLASSE)).toBe(false)
    }
    expect(namen).toEqual([])
    // De foutmelding bevat geen inhoud van het plan.
    expect(new ExportMisluktFout('png').message).not.toMatch(/Sam|Onderdeel/)
  })
})
