import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CommentsPanel } from './CommentsPanel'
import type { FamilyPlan } from '../types'

const node = '00000000-0000-4000-8000-000000000001'
const plan: FamilyPlan = {
  id: 'p',
  familyMember: { id: node, name: 'Sam' },
  aspects: [{ id: 'a', title: 'School', color: '#FF6B6B', details: [] }],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}
const props = { plan, comments: [], history: [], author: null, readOnly: false, onAuthor: vi.fn(), onAdd: vi.fn(), onResolve: vi.fn(), onClose: vi.fn() }

describe('CommentsPanel', () => {
  it('toont wie wat wanneer deed, nieuwste eerst, en een opmerking over een verdwenen onderdeel', () => {
    const html = renderToStaticMarkup(
      <CommentsPanel
        {...props}
        comments={[{ id: 'c', nodeId: 'weg', by: 'An', at: '2026-01-01T10:00:00Z', text: '<b>x</b>', resolved: false }]}
        history={[
          { by: 'An', at: '2026-01-01T09:00:00Z', summary: 'Plan bewerkt' },
          { by: null, at: '2026-01-01T11:00:00Z', summary: 'Opmerking geplaatst' },
        ]}
      />,
    )
    expect(html).toContain('An: Plan bewerkt')
    expect(html).toContain('Onbekend: Opmerking geplaatst')
    expect(html.indexOf('Opmerking geplaatst')).toBeLessThan(html.indexOf('Plan bewerkt'))
    expect(html).toContain('niet meer in het plan')
    // Tekst van een opmerking wordt als tekst getoond, nooit als HTML.
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
  })
  it('toont geen formulier in alleen-lezen', () => {
    expect(renderToStaticMarkup(<CommentsPanel {...props} readOnly />)).not.toContain('<form')
  })
})
