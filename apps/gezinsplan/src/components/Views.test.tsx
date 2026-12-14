import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PersonFields } from './Views'
import { PlanContext, type PlanContextValue } from './PlanContext'
import { NoticeProvider } from './Notice'
import type { FamilyPlan } from '../types'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

const planWithPhoto = (photo: string | undefined): FamilyPlan => ({
  id: 'p',
  familyMember: { id: 'm', name: 'Sam', photo },
  aspects: [],
  createdAt: new Date(0),
  updatedAt: new Date(0),
})

const render = (plan: FamilyPlan) => {
  const ctx: PlanContextValue = { plan, update: () => {}, focusId: null, setFocusId: () => {}, notify: () => {}, planBytes: () => 0 }
  return renderToStaticMarkup(
    <NoticeProvider>
      <PlanContext.Provider value={ctx}>
        <PersonFields />
      </PlanContext.Provider>
    </NoticeProvider>,
  )
}

// De state wordt normaal genormaliseerd, maar de weergave mag daar niet op rekenen:
// een externe foto zou bij elke render het IP-adres lekken (#4, ADR-0001).
describe('PersonFields: foto', () => {
  it.each(['https://tracker.example/foto.jpg', '//tracker.example/f.jpg', 'data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)'])(
    'rendert %s niet als <img>',
    (photo) => {
      const html = render(planWithPhoto(photo))
      expect(html).not.toMatch(/<img/i)
      expect(html).not.toContain('tracker.example')
      expect(html).toContain('aria-label="Foto toevoegen"')
      expect(html).not.toContain('Foto weg')
    },
  )

  it('rendert een ingebedde foto wel', () => {
    const html = render(planWithPhoto(PNG))
    expect(html).toContain(`<img src="${PNG}"`)
    expect(html).toContain('aria-label="Foto wijzigen"')
    expect(html).toContain('Foto weg')
  })
})
