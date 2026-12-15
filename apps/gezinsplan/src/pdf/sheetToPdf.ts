import type { Layout } from '../components/mindmapLayout'
import { linkPath } from '../components/mindmapLayout'
import { helveticaWidth } from './helvetica'
import { toWinAnsi, type Op, type PathSeg, type Rgb, type StructRole, type StructTag } from './pdfWriter'

/*
 * Zet het getoonde blad om naar tekenbewerkingen voor de PDF (#28).
 *
 * De PDF volgt dezelfde indeling als afdruk, PNG en SVG: de kaarten en verbindingen komen uit
 * `computeLayout` (via `layout` en de gemeten posities in het blad), er is geen eigen indeling.
 * Verbindingen worden uit `layout` getekend; kaarten, lijnen en tekst uit de berekende stijl van het
 * blad zelf. Zo staat de tekst als echte tekst in de PDF (selecteerbaar, doorzoekbaar).
 * Bediening (greep, verplaatsknoppen, menu, "Klaar", bladrand) staat niet in de uitvoer: de aanroeper
 * zet vooraf `pv-exporting` op het blad, en verborgen elementen slaan we over.
 * Alles gebeurt lokaal in het geheugen; er is geen netwerkverkeer (ADR-0001).
 *
 * Structuur (review #28, toegankelijkheid): de naam in het midden is de H1 en komt eerst in de
 * leesvolgorde, kaarttitels zijn H2, kolomtitels H3, en elk blok tekst (alinea, lijstitem, ...) is een P.
 * De volgorde volgt de DOM, dus dezelfde volgorde als de leesweergave en de screenreader in de app.
 */

export interface Transform {
  /** Schaal van blad-eenheden (CSS-pixels) naar punten. */
  s: number
  dx: number
  dy: number
}

const INK: Rgb = [0x33 / 255, 0x33 / 255, 0x4d / 255]

/** Past het blad in het vrije vlak van de pagina, gecentreerd. Alle maten in punten. */
export function fitSheet(area: { x: number; y: number; w: number; h: number }, sheetW: number, sheetH: number): Transform {
  const s = Math.min(area.w / Math.max(1, sheetW), area.h / Math.max(1, sheetH))
  return { s, dx: area.x + (area.w - sheetW * s) / 2, dy: area.y + (area.h - sheetH * s) / 2 }
}

/** Een kleur uit een berekende stijl, met de dekking over wit gemengd (de PDF kent hier geen transparantie). */
export function parseColor(value: string): { rgb: Rgb; a: number } | null {
  const v = value.trim().toLowerCase()
  if (!v || v === 'transparent') return null
  const m = /^(rgba?|color\(srgb)\s*\(?\s*([^)]*)\)?$/.exec(v)
  if (!m) return null
  const parts = m[2].split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 3) return null
  const scale = m[1] === 'color(srgb' ? 1 : 255
  const ch = parts.slice(0, 3).map((p) => Math.min(1, Math.max(0, parseFloat(p) / scale)))
  if (ch.some(Number.isNaN)) return null
  let a = 1
  if (parts[3] !== undefined) a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])
  if (Number.isNaN(a) || a <= 0) return null
  const mix = ch.map((c) => c * a + (1 - a)) as unknown as [number, number, number]
  return { rgb: mix, a }
}

/** Parser voor de paden van `linkPath` (M, V, H, C, absoluut). */
export function parseLinkPath(d: string): PathSeg[] {
  const segs: PathSeg[] = []
  const re = /([MVHC])([^MVHC]*)/g
  let cur: [number, number] = [0, 0]
  for (const m of d.matchAll(re)) {
    const n = m[2].split(/[\s,]+/).filter(Boolean).map(Number)
    if (m[1] === 'M') segs.push({ c: 'M', p: (cur = [n[0], n[1]]) })
    else if (m[1] === 'V') segs.push({ c: 'L', p: (cur = [cur[0], n[0]]) })
    else if (m[1] === 'H') segs.push({ c: 'L', p: (cur = [n[0], cur[1]]) })
    else {
      segs.push({ c: 'C', p: [n[0], n[1], n[2], n[3], n[4], n[5]] })
      cur = [n[4], n[5]]
    }
  }
  return segs
}

const tp = (t: Transform, x: number, y: number): [number, number] => [t.dx + x * t.s, t.dy + y * t.s]

/** De verbindingen van het blad, met pijlpunt, uit dezelfde `layout` als het scherm. */
export function linkOps(layout: Layout, t: Transform): Op[] {
  const ops: Op[] = []
  for (const l of layout.links) {
    const from = l.from === '__center' ? layout.center : layout.boxes[l.from]
    const to = layout.boxes[l.to]
    if (!from || !to) continue
    const segs = parseLinkPath(linkPath(l, from, to))
    if (segs.length < 2) continue
    const width = (l.sub ? 2 : 3) * t.s
    const mapped: PathSeg[] = segs.map((s) => {
      if (s.c === 'M' || s.c === 'L') return { c: s.c, p: tp(t, s.p[0], s.p[1]) }
      if (s.c === 'C') {
        const a = tp(t, s.p[0], s.p[1])
        const b = tp(t, s.p[2], s.p[3])
        const c = tp(t, s.p[4], s.p[5])
        return { c: 'C', p: [...a, ...b, ...c] }
      }
      return s
    })
    const blend = l.sub ? 0.75 : 1
    const color = INK.map((c) => c * blend + (1 - blend)) as unknown as Rgb
    ops.push({ k: 'path', segs: mapped, stroke: color, width })
    // Pijlpunt in de richting van het laatste stuk (zoals de marker in het scherm).
    const last = mapped[mapped.length - 1]
    const prev = mapped[mapped.length - 2]
    if (last.c === 'Z' || prev.c === 'Z') continue
    const end: [number, number] = last.c === 'C' ? [last.p[4], last.p[5]] : last.p
    const ref: [number, number] = last.c === 'C' ? [last.p[2], last.p[3]] : prev.c === 'C' ? [prev.p[4], prev.p[5]] : prev.p
    const ang = Math.atan2(end[1] - ref[1], end[0] - ref[0])
    const len = 6 * width
    const half = 3 * width
    const bx = end[0] - Math.cos(ang) * len
    const by = end[1] - Math.sin(ang) * len
    ops.push({
      k: 'path',
      segs: [
        { c: 'M', p: end },
        { c: 'L', p: [bx - Math.sin(ang) * half, by + Math.cos(ang) * half] },
        { c: 'L', p: [bx + Math.sin(ang) * half, by - Math.cos(ang) * half] },
        { c: 'Z' },
      ],
      fill: color,
    })
  }
  return ops
}

export type Ctx = { origin: DOMRect; k: number; t: Transform; ops: Op[]; nextId: number }

const px = (v: string) => parseFloat(v) || 0

function box(ctx: Ctx, r: DOMRect) {
  const [x, y] = tp(ctx.t, (r.left - ctx.origin.left) / ctx.k, (r.top - ctx.origin.top) / ctx.k)
  return { x, y, w: (r.width / ctx.k) * ctx.t.s, h: (r.height / ctx.k) * ctx.t.s }
}

function paintBox(ctx: Ctx, el: Element, cs: CSSStyleDeclaration, r: DOMRect) {
  const b = box(ctx, r)
  if (b.w <= 0 || b.h <= 0) return
  const s = ctx.t.s
  const bg = parseColor(cs.backgroundColor)
  const rv = cs.borderTopLeftRadius
  const radius = rv.includes('%') ? (Math.min(b.w, b.h) * px(rv)) / 100 : px(rv) * s
  const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).map((side) => {
    const w = px(cs.getPropertyValue(`border-${side.toLowerCase()}-width`))
    const style = cs.getPropertyValue(`border-${side.toLowerCase()}-style`)
    const col = parseColor(cs.getPropertyValue(`border-${side.toLowerCase()}-color`))
    return w > 0 && style !== 'none' && style !== 'hidden' && col ? { w: w * s, col: col.rgb, dashed: style === 'dashed' || style === 'dotted' } : null
  })
  const uniform = sides[0] && sides.every((x) => x && x.w === sides[0]!.w && x.col.join() === sides[0]!.col.join() && x.dashed === sides[0]!.dashed)
  if (bg || uniform) {
    const lw = uniform ? sides[0]!.w : 0
    ctx.ops.push({
      k: 'rect',
      x: b.x + lw / 2,
      y: b.y + lw / 2,
      w: b.w - lw,
      h: b.h - lw,
      fill: bg?.rgb,
      stroke: uniform ? sides[0]!.col : undefined,
      lineWidth: lw,
      radius: Math.max(0, radius - lw / 2),
    })
  }
  if (!uniform) {
    const edges = [
      [b.x, b.y + (sides[0]?.w ?? 0) / 2, b.x + b.w, b.y + (sides[0]?.w ?? 0) / 2],
      [b.x + b.w - (sides[1]?.w ?? 0) / 2, b.y, b.x + b.w - (sides[1]?.w ?? 0) / 2, b.y + b.h],
      [b.x, b.y + b.h - (sides[2]?.w ?? 0) / 2, b.x + b.w, b.y + b.h - (sides[2]?.w ?? 0) / 2],
      [b.x + (sides[3]?.w ?? 0) / 2, b.y, b.x + (sides[3]?.w ?? 0) / 2, b.y + b.h],
    ]
    sides.forEach((side, i) => {
      if (!side) return
      const [x1, y1, x2, y2] = edges[i]
      ctx.ops.push({ k: 'line', x1, y1, x2, y2, color: side.col, width: side.w, dash: side.dashed ? [3 * s, 2 * s] : undefined })
    })
  }
  void el
}

/** Tot deze zijde (px) is een afbeelding "klein": een QR-code, pictogram of logo, waar elke pixel telt. */
export const SMALL_IMAGE_PX = 256

/**
 * Hoe een afbeelding naar de canvas gaat. Een kleine afbeelding (QR-code) schalen we zonder
 * vervaging (nearest-neighbour) naar een geheel veelvoud van haar eigen pixels en bewaren we als JPEG
 * met kwaliteit 1.0: een QR-code blijft zo scherp en scanbaar. De writer kent geen PNG/Flate, en we
 * voegen geen dependency toe. Een grote afbeelding (foto) schalen we vloeiend, met kwaliteit 0.88.
 */
export function imagePlan(nw: number, nh: number, rw: number, rh: number, cover = false): { w: number; h: number; small: boolean; quality: number } {
  if (Math.max(nw, nh) <= SMALL_IMAGE_PX) {
    const m = Math.max(1, Math.min(Math.floor(1400 / Math.max(nw, nh, 1)), Math.ceil((Math.max(rw, rh, 1) * 2) / Math.max(nw, nh, 1))))
    if (cover) {
      // Bijgesneden naar het vak: de verhouding van het vak, met de langste zijde op dezelfde maat.
      const k = (Math.max(nw, nh) * m) / Math.max(rw, rh, 1)
      return { w: Math.max(1, Math.round(rw * k)), h: Math.max(1, Math.round(rh * k)), small: true, quality: 1 }
    }
    return { w: nw * m, h: nh * m, small: true, quality: 1 }
  }
  const f = Math.min(1, 1400 / Math.max(rw, rh, 1)) * 2
  return { w: Math.max(1, Math.round(rw * Math.min(f, 2))), h: Math.max(1, Math.round(rh * Math.min(f, 2))), small: false, quality: 0.88 }
}

/** JPEG van een afbeelding uit het blad (data-URL), eventueel bijgesneden naar `object-fit: cover` en rond. */
export function imageOp(ctx: Ctx, img: HTMLImageElement, cs: CSSStyleDeclaration, r: DOMRect, tag: StructTag | undefined): Op | null {
  if (!img.complete || !img.naturalWidth || typeof document === 'undefined') return null
  const b = box(ctx, r)
  const nw = img.naturalWidth
  const nh = img.naturalHeight
  const cover = cs.objectFit === 'cover'
  const plan = imagePlan(nw, nh, r.width, r.height, cover)
  const { w, h } = plan
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')
  if (!g) return null
  if (plan.small) g.imageSmoothingEnabled = false
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, w, h)
  if (cs.borderTopLeftRadius.includes('%') && px(cs.borderTopLeftRadius) >= 50) {
    g.beginPath()
    g.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
    g.clip()
  }
  if (cover) {
    const sc = Math.max(w / nw, h / nh)
    g.drawImage(img, (w - nw * sc) / 2, (h - nh * sc) / 2, nw * sc, nh * sc)
  } else g.drawImage(img, 0, 0, w, h)
  const url = canvas.toDataURL('image/jpeg', plan.quality)
  const b64 = url.slice(url.indexOf(',') + 1)
  if (!url.startsWith('data:image/jpeg') || !b64) return null
  const bin = atob(b64)
  const jpeg = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return { k: 'image', x: b.x, y: b.y, w: b.w, h: b.h, jpeg, pxW: w, pxH: h, tag }
}

/** Eén stuk van een woord op één regel, met de rechthoek op het scherm. */
interface Piece {
  text: string
  rect: DOMRect
}

/**
 * `measured`: de rechthoek is de echte maat van de tekst op het scherm; dan schaalt de PDF het woord ernaar.
 * `rest`: een woord dat over regels breekt, staat als één tekstfragment per regel (de eerste is `r`), in één
 * stuk gemarkeerde inhoud met het hele woord als ActualText: zoeken vindt het woord, en elk stuk blijft op zijn regel.
 */
function pushText(ctx: Ctx, text: string, r: DOMRect, cs: CSSStyleDeclaration, tag: StructTag | undefined, measured = true, rest: Piece[] = []) {
  const col = parseColor(cs.color)?.rgb ?? ([0, 0, 0] as const)
  const sizePx = px(cs.fontSize) || 13
  const size = sizePx * ctx.t.s
  const upper = (x: string) => (cs.textTransform === 'uppercase' ? x.toUpperCase() : cs.textTransform === 'lowercase' ? x.toLowerCase() : x)
  const bold = (parseInt(cs.fontWeight, 10) || (cs.fontWeight === 'bold' ? 700 : 400)) >= 600
  const place = (piece: Piece) => {
    const b = box(ctx, piece.rect)
    // De grondlijn ligt op ongeveer 80 % van de tekstrechthoek (stijging van Helvetica).
    return { b, y: b.y + b.h * 0.81, text: upper(piece.text) }
  }
  const first = place({ text, rect: r })
  const more = rest.map(place)
  ctx.ops.push({
    k: 'text',
    x: first.b.x,
    y: first.y,
    text: first.text,
    size,
    bold,
    italic: cs.fontStyle === 'italic' || cs.fontStyle === 'oblique',
    color: col,
    w: measured ? first.b.w : undefined,
    tag,
    frags: more.length ? more.map((m) => ({ x: m.b.x, y: m.y, text: m.text, w: measured ? m.b.w : undefined })) : undefined,
    actualText: more.length ? [first, ...more].map((m) => m.text).join('') : undefined,
  })
  if (cs.textDecorationLine.includes('underline')) {
    for (const m of [first, ...more]) {
      ctx.ops.push({ k: 'line', x1: m.b.x, y1: m.y + size * 0.12, x2: m.b.x + m.b.w, y2: m.y + size * 0.12, color: col, width: Math.max(0.4, size * 0.06) })
    }
  }
}

/** Groepeert de tekens van een woord per regel tot stukken: tekens op dezelfde hoogte horen bij elkaar. */
export function groupByLine(chars: { ch: string; rect: DOMRect }[]): Piece[] {
  const pieces: Piece[] = []
  let cur: { text: string; left: number; right: number; top: number; bottom: number } | null = null
  const close = () => {
    if (cur) pieces.push({ text: cur.text, rect: new DOMRect(cur.left, cur.top, cur.right - cur.left, cur.bottom - cur.top) })
    cur = null
  }
  for (const { ch, rect: q } of chars) {
    if (cur && Math.abs(q.top - cur.top) < Math.max(1, q.height / 2)) {
      cur.text += ch
      cur.right = Math.max(cur.right, q.right)
      cur.left = Math.min(cur.left, q.left)
      cur.bottom = Math.max(cur.bottom, q.bottom)
    } else {
      close()
      cur = { text: ch, left: q.left, right: q.right, top: q.top, bottom: q.bottom }
    }
  }
  close()
  return pieces
}

function paintText(ctx: Ctx, node: Text, cs: CSSStyleDeclaration, tag: StructTag | undefined) {
  const data = node.data
  const range = document.createRange()
  for (const m of data.matchAll(/\S+/g)) {
    range.setStart(node, m.index)
    range.setEnd(node, m.index + m[0].length)
    const rects = [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0)
    if (rects.length === 1) pushText(ctx, m[0], rects[0], cs, tag)
    else if (rects.length > 1) {
      // Een woord dat zelf afbreekt: de tekens per regel groeperen tot één fragment, zodat het woord
      // als geheel doorzoekbaar blijft (ActualText) en elk stuk op zijn eigen regel staat.
      const chars: { ch: string; rect: DOMRect }[] = []
      for (let i = 0; i < m[0].length; i++) {
        range.setStart(node, m.index! + i)
        range.setEnd(node, m.index! + i + 1)
        const q = range.getClientRects()[0]
        if (q && q.width > 0) chars.push({ ch: m[0][i], rect: q })
      }
      const [head, ...rest] = groupByLine(chars)
      if (head) pushText(ctx, head.text, head.rect, cs, tag, true, rest)
    }
  }
}

function paintInput(ctx: Ctx, input: HTMLInputElement | HTMLTextAreaElement, cs: CSSStyleDeclaration, r: DOMRect, tag: StructTag) {
  if (!input.value) return
  const b = box(ctx, r)
  const size = px(cs.fontSize) * ctx.t.s
  const bold = (parseInt(cs.fontWeight, 10) || 400) >= 600
  const text = cs.textTransform === 'uppercase' ? input.value.toUpperCase() : input.value
  // Binnen een invoerveld meten we geen woorden; de breedte in Helvetica is genoeg om te centreren.
  const approx = helveticaWidth(toWinAnsi(text), size, bold)
  const inner = b.w - (px(cs.paddingLeft) + px(cs.paddingRight)) * ctx.t.s
  const left = b.x + px(cs.paddingLeft) * ctx.t.s
  const x = cs.textAlign === 'center' ? left + Math.max(0, (inner - approx) / 2) : left
  ctx.ops.push({ k: 'text', x, y: b.y + b.h * 0.5 + size * 0.35, text, size, bold, color: parseColor(cs.color)?.rgb ?? [0, 0, 0], tag })
}

function paintListMarker(ctx: Ctx, li: HTMLElement, cs: CSSStyleDeclaration, tag: StructTag) {
  const parent = li.parentElement
  if (!parent || cs.display !== 'list-item' || cs.listStyleType === 'none') return
  const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT)
  let first: Text | null = null
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if ((n as Text).data.trim()) {
      first = n as Text
      break
    }
  }
  if (!first) return
  const range = document.createRange()
  range.selectNodeContents(first)
  const q = range.getClientRects()[0]
  if (!q) return
  const ordered = parent.tagName === 'OL'
  const index = ordered ? [...parent.children].filter((c) => c.tagName === 'LI').indexOf(li) + 1 : 0
  const label = ordered ? `${index}.` : '•'
  const sizePx = px(cs.fontSize) || 13
  const rect = new DOMRect(q.left - sizePx * ctx.k * (ordered ? 1.3 : 0.9), q.top, sizePx * ctx.k, q.height)
  pushText(ctx, label, rect, cs, tag, false)
}

/** De rol van een element in de structuur; `null` voor inline-elementen, die bij hun ouder horen. */
export function structRole(el: Element, display: string): StructRole | null {
  const cl = el.classList
  if (cl.contains('pv-name')) return 'H1'
  if (cl.contains('pv-title') || cl.contains('pv-title-input')) return 'H2'
  if (cl.contains('pv-col-title') || cl.contains('pv-col-input')) return 'H3'
  const h = /^h([1-6])$/i.exec(el.tagName)
  // Koppen in de inhoud van een kaart staan onder de kaarttitel (H2): ze schuiven twee niveaus op.
  if (h) return `H${Math.min(6, Number(h[1]) + 2)}` as StructRole
  if (display === 'inline' || display === 'contents') return null
  return 'P'
}

function walk(ctx: Ctx, el: Element, parent: StructTag | undefined) {
  const cs = getComputedStyle(el)
  if (cs.display === 'none' || cs.visibility === 'hidden') return
  const tag = el.tagName.toLowerCase()
  if (tag === 'script' || tag === 'style' || tag === 'svg' || tag === 'canvas') return
  const r = el.getBoundingClientRect()
  paintBox(ctx, el, cs, r)
  if (tag === 'img') {
    // Een afbeelding met een beschrijving is een Figure; met alt="" (zoals de foto in het midden) is ze
    // versiering en wordt ze een Artifact. We verzinnen zelf geen beschrijving.
    const alt = (el as HTMLImageElement).alt.trim()
    const op = imageOp(ctx, el as HTMLImageElement, cs, r, alt ? { role: 'Figure', id: ctx.nextId++, alt } : undefined)
    if (op) ctx.ops.push(op)
    return
  }
  const role = structRole(el, cs.display)
  // De H1 (naam in het midden) heeft id 0: eerst in de leesvolgorde, ook al staat ze als laatste in de DOM.
  const own: StructTag | undefined = role ? { role, id: role === 'H1' ? 0 : ctx.nextId++ } : (parent ?? { role: 'P', id: ctx.nextId++ })
  if (tag === 'input' || tag === 'textarea') {
    paintInput(ctx, el as HTMLInputElement, cs, r, own)
    return
  }
  if (tag === 'li') paintListMarker(ctx, el as HTMLElement, cs, own)
  el.childNodes.forEach((n) => {
    if (n.nodeType === 1) walk(ctx, n as Element, own)
    else if (n.nodeType === 3) paintText(ctx, n as Text, cs, own)
  })
}

/**
 * De tekenbewerkingen van het hele blad. `sheet` is het blad (`.pv-sheet`) met `pv-exporting` erop;
 * `layout` levert de verbindingen. De schaal op het scherm (CSS-transform) wordt eruit gerekend.
 */
export function sheetOps(sheet: HTMLElement, layout: Layout, t: Transform): Op[] {
  const origin = sheet.getBoundingClientRect()
  const k = origin.width / Math.max(1, sheet.offsetWidth) || 1
  // Id 0 is voor de H1; verbindingen (linkOps) zijn opmaak en krijgen geen id.
  const ctx: Ctx = { origin, k, t, ops: linkOps(layout, t), nextId: 1 }
  sheet.childNodes.forEach((n) => {
    if (n.nodeType === 1) walk(ctx, n as Element, undefined)
  })
  return ctx.ops
}

/** Onder deze lettergrootte (pt) is de tekst op papier moeilijk te lezen: dan waarschuwen we vóór de export. */
export const MIN_READABLE_PT = 6

/** De kleinste lettergrootte (pt) van de tekst op het blad, of `null` zonder tekst. */
export function smallestTextSize(ops: Op[]): number | null {
  let min: number | null = null
  for (const op of ops) if (op.k === 'text' && op.size > 0 && (min === null || op.size < min)) min = op.size
  return min
}
