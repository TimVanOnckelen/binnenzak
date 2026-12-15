import type { FamilyPlan } from '../types'
import { normalizePosition, type Position } from '../positions'

export const CARD_W = 300
export const SUB_INDENT = 34 // sub-parts hang under their domain, indented outward
export const SUB_W = CARD_W - SUB_INDENT
export const GAP_Y = 30
export const SUB_GAP_Y = 12
export const CENTER_GAP_X = 110
export const MARGIN = 40

export type Box = { x: number; y: number; w: number; h: number }
export interface Link {
  from: string
  to: string
  sub: boolean
  /** Which side of the name the domain is on. */
  dir: 1 | -1
  /** Subonderdeel met een eigen positie: geen elleboog onder zijn onderdeel, maar een bocht vanaf de zijkant. */
  moved?: boolean
}
export interface Frame {
  minX: number
  minY: number
  maxX: number
  maxY: number
}
export interface Layout {
  boxes: Record<string, Box>
  center: Box
  width: number
  height: number
  links: Link[]
  /** Het blad in het stelsel van de naamkaart (oorsprong = midden van de naamkaart); om het bij het slepen vast te houden. */
  frame: Frame
}

/**
 * `fixedFrame`: houdt het blad vast (bij het slepen), zodat het blad niet meegroeit en de kaart niet onder de
 * aanwijzer wegschuift. Bij het loslaten wordt het blad weer berekend.
 */
export function computeLayout(plan: FamilyPlan, size: Record<string, { w: number; h: number }>, ratio: number, fixedFrame?: Frame): Layout | null {
  const centerSize = size.__center
  if (!centerSize) return null

  // A block = a domain card with its sub-parts stacked underneath.
  const blocks = plan.aspects.map((a) => {
    const own = size[a.id] ?? { w: CARD_W, h: 80 }
    const subs = (a.subAspects ?? []).map((s) => ({ s, ...(size[s.id] ?? { w: SUB_W, h: 60 }) }))
    const h = own.h + subs.reduce((t, s) => t + SUB_GAP_Y + s.h, 0)
    return { a, own, subs, h }
  })

  // Split the list in reading order (right side top→bottom, then left side bottom→top)
  // at the point where both sides are closest in height.
  const stackH = (list: typeof blocks) => list.reduce((t, b) => t + b.h, 0) + Math.max(0, list.length - 1) * GAP_Y
  let split = Math.ceil(blocks.length / 2)
  let best = Infinity
  for (let k = 1; k <= blocks.length; k++) {
    const worst = Math.max(stackH(blocks.slice(0, k)), stackH(blocks.slice(k)))
    if (worst < best - 0.5) {
      best = worst
      split = k
    }
  }
  const right = blocks.slice(0, split)
  const left = blocks.slice(split).reverse()

  const boxes: Record<string, Box> = {}
  const links: Link[] = []

  const placeSide = (list: typeof blocks, dir: 1 | -1) => {
    let y = -stackH(list) / 2
    const cardX = dir === 1 ? centerSize.w / 2 + CENTER_GAP_X : -(centerSize.w / 2 + CENTER_GAP_X) - CARD_W
    list.forEach((b) => {
      boxes[b.a.id] = { x: cardX, y, w: b.own.w, h: b.own.h }
      links.push({ from: '__center', to: b.a.id, sub: false, dir })
      let sy = y + b.own.h
      b.subs.forEach((s) => {
        sy += SUB_GAP_Y
        const sx = dir === 1 ? cardX + SUB_INDENT : cardX
        boxes[s.s.id] = { x: sx, y: sy, w: s.w, h: s.h }
        links.push({ from: b.a.id, to: s.s.id, sub: true, dir })
        sy += s.h
      })
      y += b.h + GAP_Y
    })
  }
  placeSide(right, 1)
  placeSide(left, -1)

  // Eigen posities (spec mindmap-bewerken.md §2.4): eerst de automatische schikking voor alle kaarten,
  // daarna krijgt een kaart met positie haar eigen plek. Een kaart zonder positie blijft staan, een
  // subonderdeel zonder positie verhuist mee met zijn onderdeel.
  const autoDir = new Map(links.map((l) => [l.to, l.dir]))
  links.length = 0
  const sideOf = (b: Box): 1 | -1 => (b.x + b.w / 2 >= 0 ? 1 : -1)
  plan.aspects.forEach((a) => {
    const box = boxes[a.id]
    if (!box) return
    const before = { x: box.x, y: box.y }
    const p = normalizePosition(a.x, a.y)
    if (p) {
      box.x = p.x
      box.y = p.y
    }
    links.push({ from: '__center', to: a.id, sub: false, dir: sideOf(box) })
    ;(a.subAspects ?? []).forEach((s) => {
      const sb = boxes[s.id]
      if (!sb) return
      const sp = normalizePosition(s.x, s.y)
      if (sp) {
        sb.x = box.x + sp.x
        sb.y = box.y + sp.y
        links.push({ from: a.id, to: s.id, sub: true, dir: sb.x + sb.w / 2 >= box.x + box.w / 2 ? 1 : -1, moved: true })
      } else {
        sb.x += box.x - before.x
        sb.y += box.y - before.y
        links.push({ from: a.id, to: s.id, sub: true, dir: autoDir.get(s.id) ?? 1 })
      }
    })
  })

  const center: Box = { x: -centerSize.w / 2, y: -centerSize.h / 2, w: centerSize.w, h: centerSize.h }
  const all = [center, ...Object.values(boxes)]
  let minX = Math.min(...all.map((b) => b.x)) - MARGIN
  let maxX = Math.max(...all.map((b) => b.x + b.w)) + MARGIN
  let minY = Math.min(...all.map((b) => b.y)) - MARGIN
  let maxY = Math.max(...all.map((b) => b.y + b.h)) + MARGIN
  // A small plan should not be blown up: keep a minimum sheet width.
  const MIN_W = 1000
  if (maxX - minX < MIN_W) {
    const extra = MIN_W - (maxX - minX)
    minX -= extra / 2
    maxX += extra / 2
  }
  // Grow the sheet to the paper's proportions so what you see is what prints.
  const w = maxX - minX
  const h = maxY - minY
  if (w / h < ratio) {
    const extra = h * ratio - w
    minX -= extra / 2
    maxX += extra / 2
  } else {
    const extra = w / ratio - h
    minY -= extra / 2
    maxY += extra / 2
  }
  if (fixedFrame) ({ minX, minY, maxX, maxY } = fixedFrame)
  const frame: Frame = { minX, minY, maxX, maxY }
  const shift = (b: Box): Box => ({ ...b, x: b.x - minX, y: b.y - minY })
  Object.keys(boxes).forEach((k) => (boxes[k] = shift(boxes[k])))
  return { boxes, center: shift(center), width: maxX - minX, height: maxY - minY, links, frame }
}

/** SVG path for a connector: a curve from the name to a domain, an elbow from a domain to its sub-part. */
export const linkPath = (l: Link, from: Box, to: Box) => {
  if (l.sub && !l.moved) {
    const x = l.dir === 1 ? to.x - SUB_INDENT / 2 : to.x + to.w + SUB_INDENT / 2
    const y = to.y + Math.min(22, to.h / 2)
    const x2 = l.dir === 1 ? to.x : to.x + to.w
    return `M${x} ${from.y + from.h} V${y} H${x2}`
  }
  const x1 = l.dir === 1 ? from.x + from.w : from.x
  const x2 = l.dir === 1 ? to.x : to.x + to.w
  const y1 = from.y + from.h / 2
  const y2 = to.y + Math.min(to.h / 2, 40)
  const mx = (x1 + x2) / 2
  return `M${x1} ${y1} C${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`
}


/**
 * Waar een kaart nu staat, in de positie-eenheden van het bestand (spec §2.1): een onderdeel tegenover
 * het midden van de naamkaart, een subonderdeel tegenover de linkerbovenhoek van zijn onderdeel.
 * Ook voor een kaart zonder eigen positie: dat is dan haar automatische plek.
 */
export function currentPosition(plan: FamilyPlan, layout: Layout, id: string): Position | null {
  const box = layout.boxes[id]
  if (!box) return null
  const parent = plan.aspects.find((a) => (a.subAspects ?? []).some((s) => s.id === id))
  const origin = parent
    ? layout.boxes[parent.id]
    : { x: layout.center.x + layout.center.w / 2, y: layout.center.y + layout.center.h / 2 }
  if (!origin) return null
  return { x: Math.round(box.x - origin.x), y: Math.round(box.y - origin.y) }
}
