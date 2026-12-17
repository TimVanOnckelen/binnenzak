/*
 * Structuur van het profiel `beperkt` (signaleringsplan §3.3.1), na het filteren door DOMPurify.
 * Werkt op het DOM-fragment dat DOMPurify teruggeeft, dus zonder eigen HTML-parser. Het fragment
 * bevat al alleen p, br, strong, em, ul en li zonder attributen; hier komt de nesting in orde:
 * - een ul in een li wordt platgemaakt (de li's ervan komen als p in de bovenliggende li);
 * - losse tekst, strong, em en br bovenaan of rechtstreeks in een li komen in een p;
 * - een li buiten een ul wordt een p; een lege ul valt weg.
 * Een item dat al in de subset zit, komt ongewijzigd terug (round-trip).
 */

const BLOCKS = new Set(['P', 'UL', 'LI'])

const isBlock = (n: Node): n is HTMLElement => n.nodeType === 1 && BLOCKS.has((n as Element).nodeName)
const hasBlock = (n: Element): boolean => n.querySelector('p, ul, li') !== null

/** Verzamelt de inhoud van een container als lijst van blokken. */
class Builder {
  readonly blocks: HTMLElement[] = []
  private run: Node[] = []
  private readonly doc: Document

  constructor(doc: Document) {
    this.doc = doc
  }

  private flushRun(): void {
    const run = this.run
    this.run = []
    // Witruimte tussen blokken is geen alinea.
    if (run.every((n) => n.nodeType === 3 && (n.textContent ?? '').trim() === '')) return
    this.blocks.push(this.paragraph(run))
  }

  private paragraph(children: Node[]): HTMLElement {
    const p = this.doc.createElement('p')
    for (const c of children) p.appendChild(c)
    return p
  }

  /** Loopt de knopen af; `plat`: binnen een li, waar een ul wordt platgemaakt. */
  walk(nodes: Iterable<Node>, plat: boolean): void {
    for (const node of Array.from(nodes)) {
      if (node.nodeType === 3 || node.nodeName === 'BR') {
        this.run.push(node.cloneNode(true))
      } else if (node.nodeType !== 1) {
        continue
      } else if (node.nodeName === 'STRONG' || node.nodeName === 'EM') {
        const el = node as Element
        if (!hasBlock(el)) this.run.push(el.cloneNode(true))
        // Opmaak om een blok heen vervalt, de tekst blijft: wat weggaat is opmaak, geen tekst.
        else this.walk(el.childNodes, plat)
      } else if (isBlock(node)) {
        this.flushRun()
        if (node.nodeName === 'UL') {
          if (plat) {
            // Geneste lijst: de li's worden p's in de bovenliggende li.
            this.walk(node.childNodes, plat)
          } else {
            const ul = this.list(node)
            if (ul) this.blocks.push(ul)
          }
        } else {
          // p, of een li buiten een ul: een eigen alinea, ook als ze leeg is.
          const inner = new Builder(this.doc)
          inner.walk(node.childNodes, plat)
          const blocks = inner.finish()
          if (blocks.length === 0) blocks.push(this.paragraph([]))
          this.blocks.push(...blocks)
        }
      }
    }
  }

  finish(): HTMLElement[] {
    this.flushRun()
    return this.blocks
  }

  private list(ul: Node): HTMLElement | null {
    const out = this.doc.createElement('ul')
    // Elke li is een punt; los materiaal tussen de li's wordt zelf een punt.
    let loose: Node[] = []
    const flushLoose = () => {
      const items = loose
      loose = []
      if (items.every((n) => n.nodeType === 3 && (n.textContent ?? '').trim() === '')) return
      out.appendChild(this.item(items))
    }
    for (const child of Array.from(ul.childNodes)) {
      if (child.nodeName === 'LI') {
        flushLoose()
        out.appendChild(this.item(Array.from(child.childNodes)))
      } else {
        loose.push(child)
      }
    }
    flushLoose()
    return out.childNodes.length > 0 ? out : null
  }

  private item(children: Node[]): HTMLElement {
    const li = this.doc.createElement('li')
    const inner = new Builder(this.doc)
    inner.walk(children, true)
    const paragraphs = inner.finish()
    if (paragraphs.length === 0) paragraphs.push(this.paragraph([]))
    for (const p of paragraphs) li.appendChild(p)
    return li
  }
}

/** Zet het gesaneerde fragment om naar de HTML-string van de subset. */
export function normalizeBeperkt(fragment: DocumentFragment): string {
  const doc = fragment.ownerDocument
  const builder = new Builder(doc)
  builder.walk(fragment.childNodes, false)
  const container = doc.createElement('div')
  for (const block of builder.finish()) container.appendChild(block)
  return container.innerHTML
}
