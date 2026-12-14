import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { RichText } from './RichText'

const PAYLOADS = [
  '<p>tekst</p><img src=x onerror="window.__pwned=1">',
  '<a href="javascript:alert(1)">klik</a>',
  '<p onclick="alert(1)">a</p><img src="https://evil.example/t.png"><svg onload="alert(1)"></svg>',
]

// Rendering is the second line of defence: even if unsanitized HTML reaches the
// component (bypassing normalizePlan), the view mode must not emit it.
describe('RichText view mode', () => {
  it.each(PAYLOADS)('renders sanitized HTML for %s', (payload) => {
    const html = renderToStaticMarkup(<RichText value={payload} onChange={() => {}} />)
    expect(html).not.toMatch(/onerror|onclick|onload/i)
    expect(html).not.toMatch(/javascript:/i)
    expect(html).not.toMatch(/evil\.example/)
    expect(html).not.toMatch(/<svg/i)
  })

  it('still renders normal formatting', () => {
    const html = renderToStaticMarkup(<RichText value="<p><strong>Sam</strong> gaat naar school</p>" onChange={() => {}} />)
    expect(html).toContain('<p><strong>Sam</strong> gaat naar school</p>')
  })
})
