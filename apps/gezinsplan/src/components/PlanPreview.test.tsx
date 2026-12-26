import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PlanPreview } from './PlanPreview'
import type { FamilyPlan } from '../types'

const XSS = '<p>ok</p><img src=x onerror="window.__pwned=1"><a href="javascript:alert(1)">x</a><img src="https://evil.example/t.png">'

// Deliberately NOT passed through normalizePlan: the preview must sanitize on its own.
const raw: FamilyPlan = {
  id: 'p',
  familyMember: { id: 'm', name: 'Sam' },
  aspects: [{ id: 'a', title: 'School', color: '#FF6B6B', details: [{ id: 'd', content: XSS, sections: [{ id: 's', title: 'K', content: XSS }] }] }],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

describe('PlanPreview', () => {
  it('renders detail and section HTML sanitized', () => {
    const html = renderToStaticMarkup(<PlanPreview plan={raw} pageSize="A4" orientation="landscape" />)
    expect(html.match(/<p>ok<\/p>/g)?.length).toBe(2)
    expect(html).not.toMatch(/onerror/i)
    expect(html).not.toMatch(/javascript:/i)
    expect(html).not.toMatch(/evil\.example/)
  })

  it('geeft een kaart met role=button geen aparte naam: de zichtbare inhoud is de naam (WCAG 2.5.3)', () => {
    const html = renderToStaticMarkup(<PlanPreview plan={raw} pageSize="A4" orientation="landscape" onSelect={() => {}} />)
    expect(html).toMatch(/role="button"/)
    expect(html).not.toMatch(/role="button"[^>]*aria-label(ledby)?=/)
    expect(html).toContain('>School<')
  })

  it('zet schikken en zoomen in één werkbalk boven het werkvlak, vóór de kaarten (spec mindmap-bewerken §7.1)', () => {
    const html = renderToStaticMarkup(<PlanPreview plan={raw} pageSize="A4" orientation="landscape" onSelect={() => {}} onMove={() => {}} onArrange={() => {}} />)
    const balk = html.indexOf('class="pv-werkbalk"')
    expect(balk).toBeGreaterThan(-1)
    expect(html.indexOf('class="pv-bar"')).toBeGreaterThan(balk)
    expect(html.indexOf('class="pv-zoom"')).toBeGreaterThan(balk)
    // De zoomknoppen liggen niet meer over het werkvlak: ze staan vóór de viewport, dus ook vóór de kaarten.
    expect(html.indexOf('class="pv-zoom"')).toBeLessThan(html.indexOf('pv-viewport'))
    expect(html).toMatch(/class="pv-zoom" role="group" aria-label="Zoomen"/)
  })
})
