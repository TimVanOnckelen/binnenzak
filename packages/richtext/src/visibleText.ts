import { sanitizeHtml } from './sanitize'

/** Limiet van een item in het Signaleringsplan, in zichtbare tekens (spec §3.3.1). */
export const ITEM_VISIBLE_LIMIT = 300

/**
 * De zichtbare tekst van HTML zoals de lezer hem ziet: de `textContent` van de gesaneerde HTML
 * (profiel `beperkt`), in NFC. Grenzen tussen alinea's en lijstpunten en een <br> tellen niet mee.
 * `&amp;` in de HTML is één teken `&`.
 */
export function visibleText(html: unknown): string {
  const clean = sanitizeHtml(html, 'beperkt')
  if (clean === '') return ''
  const t = document.createElement('template')
  t.innerHTML = clean
  return (t.content.textContent ?? '').normalize('NFC')
}

/** Aantal zichtbare tekens, geteld in codepunten (een emoji telt als één). */
export function visibleLength(html: unknown): number {
  return Array.from(visibleText(html)).length
}
