import { describe, expect, it } from 'vitest'
// Werkt alleen omdat vite.config.ts app.css via test.css.include echt laat inlezen; anders is
// een CSS-import in Vitest leeg en zou deze test niets bewaken (vandaar de lengtecontrole).
import css from './app.css?raw'

// Bewaakt de reviewbevinding bij #4 (WCAG 1.3.1/4.1.3, 2.4.11): in de smalle weergave (telefoon,
// zoom vanaf 200 %) schuift de hele pagina. Meldingen moeten dan in beeld blijven, zonder dat
// een element met focus onder de melding of de werkbalk verdwijnt.
const narrow = css.slice(css.indexOf('@media (max-width: 960px)'))

describe('meldingen in de smalle weergave', () => {
  it('leest de echte stylesheet', () => {
    expect(narrow.length).toBeGreaterThan(100)
  })

  it('blijven bovenaan in beeld (sticky) met een eigen scroll', () => {
    expect(narrow).toMatch(/\.notices\s*\{[^}]*position:\s*sticky[^}]*\}/)
    expect(narrow).toMatch(/\.notices\s*\{[^}]*top:\s*0[^}]*\}/)
    expect(narrow).toMatch(/\.notices\s*\{[^}]*max-height:[^}]*overflow-y:\s*auto[^}]*\}/)
  })

  it('houden de focus vrij via scroll-padding-top en laten de header niet sticky onder of over de melding liggen', () => {
    expect(narrow).toMatch(/scroll-padding-top:\s*calc\(var\(--notices-h/)
    expect(narrow).not.toMatch(/\.topbar\s*\{[^}]*position:\s*sticky/)
  })
})

describe('meldingen in de paginastroom (#134)', () => {
  it('hebben nergens een vaste positie die de header kan bedekken', () => {
    const regels = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.notices\b/.test(m[1]))
    expect(regels.length).toBeGreaterThan(0)
    for (const m of regels) expect(m[2]).not.toMatch(/position:\s*(fixed|absolute)/)
  })
})
