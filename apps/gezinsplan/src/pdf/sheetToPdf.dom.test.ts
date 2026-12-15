// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Layout } from '../components/mindmapLayout'
import { helveticaWidth } from './helvetica'
import { buildPdf, toWinAnsi } from './pdfWriter'
import { groupByLine, imageOp, imagePlan, MIN_READABLE_PT, sheetOps, smallestTextSize, type Ctx } from './sheetToPdf'

/*
 * #28: de omzetting van het DOM-blad naar de PDF. jsdom heeft geen indeling; we geven elk element en
 * elk woord een vaste rechthoek en controleren dan in de content stream van de PDF dat de tekst van een
 * kaart binnen de rechthoek van die kaart valt.
 */

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b)
const layout: Layout = { boxes: {}, center: { x: 0, y: 0, w: 1, h: 1 }, width: 800, height: 600, frame: { minX: 0, minY: 0, maxX: 800, maxY: 600 }, links: [] }

const CARD = rect(100, 100, 200, 90)
const OTHER = rect(400, 100, 200, 90)
const elementRects = new Map<Element, DOMRect>()

/** Woorden die op het scherm afbreken: de eerste 5 tekens op regel 1, de rest op regel 2. */
const BROKEN = 'Dagbesteding'
function wordRects(word: string, base: DOMRect, whole: boolean): DOMRect[] {
  if (word !== BROKEN) return [rect(base.left + 10, base.top + 30, word.length * 7, 14)]
  const line1 = rect(base.left + 10, base.top + 30, 5 * 7, 14)
  const line2 = rect(base.left + 10, base.top + 46, 7 * 7, 14)
  return whole ? [line1, line2] : []
}

function build() {
  const sheet = document.createElement('div')
  sheet.className = 'pv-sheet'
  Object.defineProperty(sheet, 'offsetWidth', { value: 800 })
  elementRects.set(sheet, rect(0, 0, 800, 600))
  const card = (r: DOMRect, title: string, body: string) => {
    const c = document.createElement('div')
    c.className = 'pv-card'
    c.setAttribute('style', 'background-color: rgb(255, 255, 255); border: 2px solid rgb(51, 51, 77); font-size: 12px;')
    const h = document.createElement('h3')
    h.className = 'pv-title'
    h.setAttribute('style', 'font-size: 12px;')
    h.textContent = title
    const p = document.createElement('p')
    p.textContent = body
    c.append(h, p)
    elementRects.set(c, r)
    elementRects.set(h, rect(r.left + 10, r.top + 8, 120, 16))
    elementRects.set(p, rect(r.left + 10, r.top + 30, 150, 30))
    sheet.append(c)
    return c
  }
  card(CARD, 'School', BROKEN)
  card(OTHER, 'Wonen', 'Thuis')
  document.body.append(sheet)
  return sheet
}

function mockLayout() {
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return elementRects.get(this) ?? rect(0, 0, 0, 0)
  }
  Range.prototype.getClientRects = function (this: Range) {
    const node = this.startContainer as Text
    const word = node.data.slice(this.startOffset, this.endOffset)
    const parent = node.parentElement!
    const card = parent.closest('.pv-card')!
    const base = elementRects.get(card)!
    const whole = this.endOffset - this.startOffset === BROKEN.length
    if (word.length === 1 && node.data === BROKEN) {
      const i = this.startOffset
      return [i < 5 ? rect(base.left + 10 + i * 7, base.top + 30, 7, 14) : rect(base.left + 10 + (i - 5) * 7, base.top + 46, 7, 14)] as unknown as DOMRectList
    }
    if (parent.classList.contains('pv-title')) return [rect(base.left + 10, base.top + 8, word.length * 8, 16)] as unknown as DOMRectList
    return wordRects(node.data === BROKEN ? BROKEN : word, base, whole) as unknown as DOMRectList
  }
}

afterEach(() => {
  document.body.innerHTML = ''
  elementRects.clear()
  vi.restoreAllMocks()
})

interface Drawn {
  x: number
  y: number
  w: number
  text: string
  size: number
}
/** Leest de content stream terug: rechthoeken (`re`) en tekst (`Td` + `Tj`) in PDF-coördinaten (y omhoog). */
function parseStream(pdf: string) {
  const rects: { x: number; y: number; w: number; h: number }[] = []
  const texts: Drawn[] = []
  let size = 0
  let tz = 100
  let pos: [number, number] = [0, 0]
  for (const line of pdf.split('\n')) {
    let m = /^(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re$/.exec(line)
    if (m) rects.push({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] })
    if ((m = /^\/F\d (-?[\d.]+) Tf$/.exec(line))) size = +m[1]
    if ((m = /^(-?[\d.]+) Tz$/.exec(line))) tz = +m[1]
    if ((m = /^(-?[\d.]+) (-?[\d.]+) Td$/.exec(line))) pos = [+m[1], +m[2]]
    if ((m = /^\((.*)\) Tj$/.exec(line))) {
      const text = m[1].replace(/\\(.)/g, '$1')
      texts.push({ x: pos[0], y: pos[1], w: (helveticaWidth(toWinAnsi(text), size) * tz) / 100, text, size })
    }
  }
  return { rects, texts }
}

function render() {
  mockLayout()
  const sheet = build()
  const ops = sheetOps(sheet, layout, { s: 1, dx: 0, dy: 0 })
  const pdf = latin1(buildPdf({ title: 'T', subject: 'S', creator: 'C', created: new Date(0), lang: 'nl-BE', pages: [{ width: 800, height: 600, ops }] }))
  return { ops, pdf, ...parseStream(pdf) }
}

describe('sheetOps: positie van tekst en kaarten', () => {
  it('zet de tekst van een kaart binnen de rechthoek van die kaart', () => {
    const { rects, texts } = render()
    // PDF-coördinaten: y omhoog vanaf de onderkant van een pagina van 600 hoog.
    const inPdf = (r: DOMRect) => ({ x: r.left, y: 600 - r.bottom, w: r.width, h: r.height })
    const card = inPdf(CARD)
    const other = inPdf(OTHER)
    const cardRect = rects.find((r) => Math.abs(r.w - (CARD.width - 2)) < 0.01 && Math.abs(r.h - (CARD.height - 2)) < 0.01)!
    expect(cardRect).toBeDefined()
    // De getekende rand ligt binnen de kaart (een halve lijndikte naar binnen).
    expect(cardRect.x).toBeGreaterThanOrEqual(card.x)
    expect(cardRect.y).toBeGreaterThanOrEqual(card.y)

    const inside = (t: Drawn, r: { x: number; y: number; w: number; h: number }) =>
      t.x >= r.x - 0.01 && t.x + t.w <= r.x + r.w + 0.01 && t.y >= r.y && t.y <= r.y + r.h
    const school = texts.filter((t) => ['School', 'Dagbe', 'steding'].includes(t.text))
    expect(school.map((t) => t.text).sort()).toEqual(['Dagbe', 'School', 'steding'])
    for (const t of school) expect(inside(t, card), `${t.text} valt buiten de kaart`).toBe(true)
    const wonen = texts.filter((t) => ['Wonen', 'Thuis'].includes(t.text))
    expect(wonen).toHaveLength(2)
    for (const t of wonen) {
      expect(inside(t, other), `${t.text} valt buiten zijn kaart`).toBe(true)
      expect(inside(t, card)).toBe(false)
    }
  })

  it('laat de titel boven de tekst van de kaart staan', () => {
    const { texts } = render()
    const y = (s: string) => texts.find((t) => t.text === s)!.y
    expect(y('School')).toBeGreaterThan(y('Dagbe'))
    // Een afgebroken woord: regel 1 boven regel 2.
    expect(y('Dagbe')).toBeGreaterThan(y('steding'))
  })

  it('schaalt en verschuift met de transformatie van de pagina', () => {
    mockLayout()
    const sheet = build()
    const ops = sheetOps(sheet, layout, { s: 0.5, dx: 20, dy: 10 })
    const t = ops.find((o) => o.k === 'text' && o.text === 'School')!
    expect(t.k === 'text' && t.x).toBeCloseTo(20 + (CARD.left + 10) * 0.5, 5)
    expect(t.k === 'text' && t.size).toBeCloseTo(12 * 0.5, 5)
  })
})

describe('sheetOps: afgebroken woorden', () => {
  it('zet een afgebroken woord als twee fragmenten (geen tekens los) met het hele woord als ActualText', () => {
    const { ops, pdf, texts } = render()
    const single = texts.filter((t) => t.text.length === 1)
    expect(single).toEqual([])
    const op = ops.find((o) => o.k === 'text' && o.text === 'Dagbe')!
    expect(op.k === 'text' && op.frags?.map((f) => f.text)).toEqual(['steding'])
    expect(op.k === 'text' && op.actualText).toBe('Dagbesteding')
    const hex = [...BROKEN].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')
    expect(pdf.toLowerCase()).toContain(`/actualtext <feff${hex}>`)
  })
  it('groepeert tekens per regel', () => {
    const chars = [...'abcd'].map((ch, i) => ({ ch, rect: i < 2 ? rect(i * 5, 0, 5, 10) : rect((i - 2) * 5, 14, 5, 10) }))
    const pieces = groupByLine(chars)
    expect(pieces.map((p) => p.text)).toEqual(['ab', 'cd'])
    expect(pieces[0].rect.width).toBe(10)
    expect(pieces[1].rect.top).toBe(14)
  })
})

describe('onleesbaar klein blad', () => {
  it('geeft de kleinste lettergrootte van de tekst', () => {
    mockLayout()
    const sheet = build()
    const ops = sheetOps(sheet, layout, { s: 0.4, dx: 0, dy: 0 })
    expect(smallestTextSize(ops)).toBeCloseTo(12 * 0.4, 5)
    expect(smallestTextSize(ops)!).toBeLessThan(MIN_READABLE_PT)
    expect(smallestTextSize(sheetOps(sheet, layout, { s: 1, dx: 0, dy: 0 }))!).toBeGreaterThanOrEqual(MIN_READABLE_PT)
    expect(smallestTextSize([])).toBeNull()
  })
})

describe('kleine afbeeldingen en QR-codes', () => {
  it('schaalt een kleine afbeelding naar een geheel veelvoud, met kwaliteit 1', () => {
    const p = imagePlan(33, 33, 100, 100)
    expect(p).toMatchObject({ small: true, quality: 1 })
    expect(p.w % 33).toBe(0)
    expect(p.w).toBe(p.h)
    expect(p.w).toBeGreaterThanOrEqual(100)
  })
  it('schaalt een grote afbeelding (foto) vloeiend met kwaliteit 0.88', () => {
    expect(imagePlan(1000, 800, 200, 160)).toMatchObject({ small: false, quality: 0.88 })
  })
  it('zet imageSmoothingEnabled uit en vraagt JPEG met kwaliteit 1 voor een QR-code', () => {
    const g = { imageSmoothingEnabled: true, fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(), beginPath: vi.fn(), ellipse: vi.fn(), clip: vi.fn() }
    const toDataURL = vi.fn(() => 'data:image/jpeg;base64,AAAA')
    const canvas = { width: 0, height: 0, getContext: () => g, toDataURL }
    const create = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? canvas : create(tag))) as typeof document.createElement)
    const img = { complete: true, naturalWidth: 29, naturalHeight: 29 } as HTMLImageElement
    const ctx = { origin: rect(0, 0, 800, 600), k: 1, t: { s: 1, dx: 0, dy: 0 }, ops: [], nextId: 1 } as Ctx
    const op = imageOp(ctx, img, { objectFit: 'fill', borderTopLeftRadius: '0px' } as CSSStyleDeclaration, rect(0, 0, 90, 90), undefined)
    expect(g.imageSmoothingEnabled).toBe(false)
    expect(toDataURL).toHaveBeenCalledWith('image/jpeg', 1)
    expect(canvas.width % 29).toBe(0)
    expect(op && op.k === 'image' && op.pxW).toBe(canvas.width)
  })
})
