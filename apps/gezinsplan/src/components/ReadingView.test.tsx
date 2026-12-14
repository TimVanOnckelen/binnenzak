import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReadingList } from './ReadingView'
import { PlanContext, type PlanContextValue } from './PlanContext'
import { NoticeProvider } from './Notice'
import type { FamilyPlan } from '../types'

const XSS = '<p>ok</p><img src=x onerror="window.__pwned=1"><a href="javascript:alert(1)">x</a>'
const plan: FamilyPlan = {
  id: 'p',
  familyMember: { id: 'm', name: 'Sam' },
  aspects: [
    { id: 'a', title: 'School', color: '#FF6B6B', details: [{ id: 'd', content: XSS }] },
    { id: 'b', title: 'Wonen', color: '#7FDDD4', details: [{ id: 'e', content: '' }] },
  ],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

const render = (editing: string | null) => {
  const ctx: PlanContextValue = { plan, update: () => {}, focusId: null, setFocusId: () => {}, notify: () => {}, planBytes: () => 0 }
  return renderToStaticMarkup(
    <NoticeProvider>
      <PlanContext.Provider value={ctx}>
        <ReadingList editing={editing} onEdit={() => {}} onDone={() => {}} />
      </PlanContext.Provider>
    </NoticeProvider>,
  )
}

describe('ReadingList (smartphone)', () => {
  it('toont domeinen als tekst met een bewerkknop per domein, gesaneerd', () => {
    const html = render(null)
    expect(html).toContain('<p>ok</p>')
    expect(html).not.toMatch(/onerror|javascript:/i)
    expect(html).toContain('aria-label="School bewerken"')
    expect(html).toContain('aria-label="Wonen bewerken"')
    expect(html).toContain('Nog niets ingevuld.')
    expect(html).not.toContain('domain-title')
  })
  it('zet alleen het gekozen domein in de editor', () => {
    const html = render('a')
    expect(html).toContain('domain-title')
    expect(html).toContain('Klaar met bewerken van School')
    expect(html).toContain('aria-label="Wonen bewerken"')
    expect(html).not.toContain('aria-label="School bewerken"')
  })
})
