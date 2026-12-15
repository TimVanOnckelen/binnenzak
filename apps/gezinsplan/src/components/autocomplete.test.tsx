import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import viewsSrc from './Views.tsx?raw'
import domainSrc from './DomainEditor.tsx?raw'
import { PersonFields } from './Views'
import { PlanContext, type PlanContextValue } from './PlanContext'
import { NoticeProvider } from './Notice'
import type { FamilyPlan } from '../types'

// #13: de browser bewaart getypte waarden in zijn eigen autofill-opslag, buiten onze wis-actie
// om (en buiten de modus `shared`). Daarom autocomplete=off op elk tekstveld met inhoud, ook in
// de modus `personal`.

describe('inhoudsvelden: autocomplete=off', () => {
  it('het naamveld van de jongere', () => {
    const plan: FamilyPlan = { id: 'p', familyMember: { id: 'm', name: 'Sam' }, aspects: [], createdAt: new Date(0), updatedAt: new Date(0) }
    const ctx: PlanContextValue = { plan, update: () => {}, focusId: null, setFocusId: () => {}, notify: () => {}, planBytes: () => 0 }
    const html = renderToStaticMarkup(
      <NoticeProvider>
        <PlanContext.Provider value={ctx}>
          <PersonFields />
        </PlanContext.Provider>
      </NoticeProvider>,
    )
    expect(html).toMatch(/<input[^>]*id="member-name"[^>]*autoComplete="off"|<input[^>]*autoComplete="off"[^>]*id="member-name"/)
  })

  it.each([
    ['Views.tsx', viewsSrc],
    ['DomainEditor.tsx', domainSrc],
  ])('elk tekstveld in %s (ook een nieuw veld later)', (_naam, src) => {
    const inputs = src.match(/<(?:input|TextField)\b[\s\S]*?\/>/g) ?? []
    const tekstvelden = inputs.filter((i) => !/type="(checkbox|radio|file|button)"/.test(i))
    expect(tekstvelden.length).toBeGreaterThan(0)
    for (const i of tekstvelden) expect(i).toContain('autoComplete="off"')
  })
})
