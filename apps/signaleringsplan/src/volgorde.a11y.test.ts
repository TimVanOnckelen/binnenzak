import { describe, expect, it } from 'vitest'
import appCss from './app.css?raw'

/*
 * #178, review toegankelijkheid: het paneel "Opmerkingen en geschiedenis" staat in de DOM na het
 * plan. Een CSS-`order` die het visueel erboven zet, laat de tab- en leesvolgorde afwijken van
 * wat je ziet (WCAG 2.4.3, 1.3.2). Daarom nergens een `order` in de app-stijlen.
 */
describe('visuele volgorde volgt de DOM', () => {
  it('geen CSS-order in app.css', () => {
    const zonderCommentaar = appCss.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(zonderCommentaar).not.toMatch(/(^|[;{\s])order\s*:/)
  })
})
