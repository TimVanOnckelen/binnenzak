// De vorm van het blad en de verbindingen van de mindmap. Het scherm (computeLayout in de app) en de
// PDF (sheetToPdf) tekenen dezelfde paden, daarom staat de geometrie hier en niet in de app.

/** Sub-onderdelen hangen onder hun domein, naar buiten ingesprongen. */
export const SUB_INDENT = 34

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
