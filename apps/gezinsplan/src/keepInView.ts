/*
 * Houd de actieve tekstregel in beeld tijdens het bewerken op een tablet of smartphone (#133, spec
 * mindmap-bewerken.md §8.2). Het schermtoetsenbord krimpt het zichtbare deel (`visualViewport`); de
 * browser scrolt het veld daar niet altijd zelf naartoe, zeker niet binnen het geschaalde blad.
 * Alleen geometrie: er wordt niets gelezen van wat er getypt is.
 */

export interface Band {
  top: number
  bottom: number
}

/** Hoeveel de regel moet scrollen om binnen het zichtbare deel te vallen (negatief = omhoog). 0 als ze al zichtbaar is. */
export function scrollDeltaFor(line: Band, visible: Band, margin = 12): number {
  const room = visible.bottom - visible.top
  const m = Math.min(margin, Math.max(0, (room - (line.bottom - line.top)) / 2))
  if (line.top < visible.top + m) return line.top - (visible.top + m)
  if (line.bottom > visible.bottom - m) return line.bottom - (visible.bottom - m)
  return 0
}

/** Het zichtbare deel van het scherm: zonder schermtoetsenbord als de browser `visualViewport` kent. */
export function visibleBand(win: Window = window): Band {
  const vv = win.visualViewport
  return vv ? { top: vv.offsetTop, bottom: vv.offsetTop + vv.height } : { top: 0, bottom: win.innerHeight }
}

/** De regel waar de cursor staat, of anders het veld met focus. */
function activeLine(doc: Document): { rect: DOMRect; el: HTMLElement } | null {
  const active = doc.activeElement as HTMLElement | null
  if (!active || active === doc.body) return null
  const sel = doc.getSelection()
  if (sel && sel.rangeCount > 0 && active.isContentEditable) {
    const range = sel.getRangeAt(0)
    const node = range.startContainer
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement
    if (el && active.contains(el)) {
      const r = range.getClientRects?.()[0]
      // Een lege regel heeft geen rechthoek van de selectie; dan telt het blok zelf.
      return { rect: r && r.height > 0 ? r : el.getBoundingClientRect(), el }
    }
  }
  return { rect: active.getBoundingClientRect(), el: active }
}

/** Het deel van een scrollende voorouder dat je ziet, doorsneden met het zichtbare deel van het scherm. Null als er niets overblijft. */
function ancestorBand(p: HTMLElement, visible: Band): Band | null {
  const r = p.getBoundingClientRect()
  const top = Math.max(visible.top, r.top + p.clientTop)
  const bottom = Math.min(visible.bottom, r.top + p.clientTop + p.clientHeight)
  return bottom > top ? { top, bottom } : null
}

/**
 * Scrolt de scrollende voorouders van het veld, van binnen naar buiten. Elke voorouder rekent met zijn eigen
 * rand (een paneel kleiner dan het scherm bedekt de regel al ver voor de rand van het scherm), doorsneden met
 * het zichtbare deel. Geeft de regel terug zoals ze na het scrollen staat, plus of er iets gescrold is.
 */
function scrollAncestors(el: HTMLElement, line: Band, visible: Band, win: Window): { line: Band; scrolled: boolean } {
  let cur = line
  let scrolled = false
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p === win.document.body || p === win.document.documentElement) break
    const overflowY = win.getComputedStyle(p).overflowY
    if (!/auto|scroll|overlay/.test(overflowY) || p.scrollHeight <= p.clientHeight) continue
    const region = ancestorBand(p, visible)
    if (!region) continue
    const delta = scrollDeltaFor(cur, region)
    if (delta === 0) continue
    const before = p.scrollTop
    p.scrollTop = Math.min(p.scrollHeight - p.clientHeight, Math.max(0, before + delta))
    // Browsers ronden scrollTop af; meet wat er echt verschoof.
    const moved = p.scrollTop - before
    if (moved !== 0) {
      scrolled = true
      cur = { top: cur.top - moved, bottom: cur.bottom - moved }
    }
  }
  return { line: cur, scrolled }
}

/** Scrolt het veld in beeld als de actieve regel buiten het zichtbare deel valt: eerst de scrollende voorouders (zoals `.pv-viewport`, elk met zijn eigen rand), dan het venster voor de rest. Geeft terug of er gescrold moest worden. */
export function keepActiveLineInView(win: Window = window): boolean {
  const line = activeLine(win.document)
  if (!line) return false
  const visible = visibleBand(win)
  const result = scrollAncestors(line.el, { top: line.rect.top, bottom: line.rect.bottom }, visible, win)
  // scrollIntoView rekent met het layoutviewport en ziet een regel achter het toetsenbord als zichtbaar; daarom met de berekende delta.
  const rest = scrollDeltaFor(result.line, visible)
  if (Math.abs(rest) >= 1) win.scrollBy(0, rest)
  return result.scrolled || Math.abs(rest) >= 1
}
