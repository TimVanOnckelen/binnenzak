import { describe, expect, it } from 'vitest'
import { applyPageRule, pageRuleCss } from './pageRule'
import type { PageOrientation, PageSize } from './pageRule'

// #2: het papierformaat bij afdrukken komt niet meer uit een inline <style> (de CSP blokkeert
// die), maar uit een stylesheet via CSSOM.
describe('pageRuleCss', () => {
  it.each([
    ['A4', 'landscape', '@page { size: A4 landscape; margin: 8mm; }'],
    ['A3', 'portrait', '@page { size: A3 portrait; margin: 8mm; }'],
  ] as const)('%s %s', (size, orientation, css) => {
    expect(pageRuleCss(size, orientation)).toBe(css)
  })

  it('laat geen andere tekst in de CSS komen (waarden uit localStorage zijn onbetrouwbaar)', () => {
    const css = pageRuleCss('A4; } body { background: url(x)' as PageSize, 'toString' as PageOrientation)
    expect(css).toBe('@page { size: A4 landscape; margin: 8mm; }')
  })
})

describe('applyPageRule', () => {
  it('voegt geen <style>-element toe', () => {
    const remove = applyPageRule('A4', 'portrait')
    expect(document.querySelectorAll('style')).toHaveLength(0)
    remove()
  })

  it('zet de regel als adopted stylesheet en haalt ze weer weg, als de browser dat kan', () => {
    const fake = { adoptedStyleSheets: [] as CSSStyleSheet[] } as unknown as Document
    const remove = applyPageRule('A3', 'landscape', fake)
    if (typeof CSSStyleSheet === 'undefined' || !('replaceSync' in CSSStyleSheet.prototype)) {
      // jsdom kent geen constructable stylesheets: dan is het een no-op en wordt er niets kapot gemaakt.
      expect(fake.adoptedStyleSheets).toHaveLength(0)
    } else {
      expect(fake.adoptedStyleSheets).toHaveLength(1)
      remove()
      expect(fake.adoptedStyleSheets).toHaveLength(0)
    }
    remove()
  })
})
