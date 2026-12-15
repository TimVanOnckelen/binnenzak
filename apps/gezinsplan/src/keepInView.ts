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

/** Scrollt de scrollende voorouders van het veld, van binnen naar buiten, en geeft de rest van de delta terug. */
function scrollAncestors(el: HTMLElement, delta: number, win: Window): number {
  let remaining = delta
  for (let p = el.parentElement; p && remaining !== 0; p = p.parentElement) {
    if (p === win.document.body || p === win.document.documentElement) break
    const overflowY = win.getComputedStyle(p).overflowY
    if (!/auto|scroll|overlay/.test(overflowY) || p.scrollHeight <= p.clientHeight) continue
    const before = p.scrollTop
    const max = p.scrollHeight - p.clientHeight
    p.scrollTop = Math.min(max, Math.max(0, before + remaining))
    // Browsers ronden scrollTop af; meet wat er echt verschoof.
    remaining -= p.scrollTop - before
  }
  return remaining
}

/** Scrolt het veld in beeld als de actieve regel buiten het zichtbare deel valt: eerst de scrollende voorouders (zoals `.pv-viewport`), dan het venster voor de rest. Geeft terug of er gescrold moest worden. */
export function keepActiveLineInView(win: Window = window): boolean {
  const line = activeLine(win.document)
  if (!line) return false
  const delta = scrollDeltaFor(line.rect, visibleBand(win))
  if (delta === 0) return false
  // scrollIntoView rekent met het layoutviewport en ziet een regel achter het toetsenbord als zichtbaar; daarom met de berekende delta.
  const rest = scrollAncestors(line.el, delta, win)
  if (Math.abs(rest) >= 1) win.scrollBy(0, rest)
  return true
}
