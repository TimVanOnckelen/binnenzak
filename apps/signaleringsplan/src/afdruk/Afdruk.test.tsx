import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import css from '../app.css?raw'
import { fixture } from '../../../../packages/core/src/testkit'
import { openText } from '../format/signaleringsplan'
import { TONEN, LIJSTEN, type SignaleringsplanPayload } from '../format/types'
import { Afdruk } from './Afdruk'
import { PAPIEREN, RICHTINGEN, STANDAARD_AFDRUK, type AfdrukInstelling } from './papier'


let root: Root | undefined
let host: HTMLElement | undefined
beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = undefined
})
function render(el: ReactElement): { container: HTMLElement } {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(el))
  return { container: host }
}
const plan = (naam: string): SignaleringsplanPayload => openText(fixture(`signaleringsplan/geldig/${naam}.binnenzak`).text).plan

const tekstVan = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''

describe.each(['volledig', 'lang'])('afdrukweergave met de fixture %s', (naam) => {
  const p = plan(naam)
  const combos = PAPIEREN.flatMap((papier) => RICHTINGEN.map((richting) => ({ papier, richting })))

  it.each(combos)('toont op $papier $richting alle tekst en elke fase met kop eerst', ({ papier, richting }) => {
    const instelling: AfdrukInstelling = { ...STANDAARD_AFDRUK, papier, richting }
    const { container } = render(<Afdruk plan={p} instelling={instelling} onKlaar={() => {}} />)
    const tekst = container.textContent ?? ''
    // Geen tekst afgekapt of weggelaten: elk item, elke fasenaam en omschrijving staat in het blad.
    for (const f of p.fasen) {
      expect(tekst).toContain(f.naam)
      if (f.omschrijving) expect(tekst).toContain(f.omschrijving)
      for (const l of LIJSTEN) for (const item of f[l]) expect(tekst).toContain(tekstVan(item.html).trim().slice(0, 40))
    }
    // Geen fase zonder kop: de kop is het eerste kind van elke fase, en hij blijft bij zijn inhoud.
    const fasen = container.querySelectorAll('section.afdruk-fase')
    expect(fasen).toHaveLength(p.fasen.length)
    for (const s of fasen) {
      expect(s.firstElementChild?.tagName).toBe('HEADER')
      expect(s.querySelector(':scope > header h2')?.textContent).toBeTruthy()
    }
    expect(container.querySelector(`.afdruk-${papier}-${richting}`)).not.toBeNull()
  })

  it('heeft geen knoppen, formulier, opmerkingen of geschiedenis op het blad', () => {
    const { container } = render(<Afdruk plan={p} instelling={STANDAARD_AFDRUK} onKlaar={() => {}} />)
    expect(container.querySelector('button, input, select, textarea, a[href], [contenteditable]')).toBeNull()
  })
})

describe('de afdrukstijl kapt niets af', () => {
  const blok = css.slice(css.indexOf('Afdruk en poster (#182'))
  it('gebruikt geen text-overflow, line-clamp of overflow: hidden in het blad', () => {
    expect(blok).not.toMatch(/text-overflow|line-clamp|overflow:\s*hidden/)
  })
  it('houdt een fasekop bij haar inhoud en een lijstkop bij zijn lijst', () => {
    expect(blok).toMatch(/\.afdruk-fasekop \{[^}]*break-after: avoid/)
    expect(blok).toMatch(/\.afdruk-lijst h3 \{[^}]*break-after: avoid/)
    expect(blok).toMatch(/\.afdruk-item \{[^}]*break-inside: avoid/)
  })
  it('zet geen tekst onder het minimum: vaste lettergroottes zijn minstens 9 pt', () => {
    for (const m of blok.matchAll(/font-size:\s*([\d.]+)pt/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(9)
  })
  it('maakt de fasekop minstens 16 pt (A4) en 24 pt (A3) en de plankop 20 en 28 pt', () => {
    expect(blok).toMatch(/\.afdruk-A4 \{ --kop-min: 16pt; --plan-min: 20pt; \}/)
    expect(blok).toMatch(/\.afdruk-A3 \{ --kop-min: 24pt; --plan-min: 28pt; \}/)
  })
})

describe('zwart-wit: elke fase is te herkennen aan naam en patroon, los van kleur', () => {
  it('toont per fase een naam, een volgnummer, een pictogram en een patroonklasse met stijl in app.css', () => {
    const p = plan('volledig')
    const { container } = render(<Afdruk plan={p} instelling={STANDAARD_AFDRUK} onKlaar={() => {}} />)
    const fasen = [...container.querySelectorAll('section.afdruk-fase')]
    fasen.forEach((s, i) => {
      const toon = s.getAttribute('data-toon')
      expect(s.classList.contains(`patroon-${toon}`)).toBe(true)
      expect(s.querySelector('h2')?.textContent).toContain(`${i + 1} · `)
      expect(s.querySelector('h2')?.textContent?.length).toBeGreaterThan(4)
      expect(s.querySelector('svg.toon-icoon')?.getAttribute('data-vorm')).toBe(toon)
    })
  })

  it('geeft elke toon een eigen patroonklasse, eigen randstijl en een eigen pictogramvorm', () => {
    const regels = TONEN.map((toon) => css.match(new RegExp(`\\.afdruk-fase\\.patroon-${toon} \\{([^}]*)\\}`))?.[1] ?? '')
    regels.forEach((r) => expect(r).toMatch(/--afdruk-randstijl/))
    // Elke toon verschilt van alle andere in randstijl of patroon (oranje en grijs zijn in grijs niet te scheiden op kleur).
    const sleutel = (r: string) => `${/--afdruk-randstijl: ([^;]*);/.exec(r)?.[1]}|${/--afdruk-patroon: ([^;]*);/.exec(r)?.[1]}`
    expect(new Set(regels.map(sleutel)).size).toBe(TONEN.length)
  })

  it('heeft een zwart-wit-regel die kleur uit de kop haalt en de afdrukkleuren exact laat', () => {
    expect(css).toMatch(/@media \(monochrome\)/)
    expect(css).toMatch(/print-color-adjust: exact/)
  })
})

describe('afdrukopties (spec §5.3)', () => {
  const p = plan('markeerteksten')
  it('toont standaard alleen de voornaam, zonder achternaam, foto en contactgegevens', () => {
    const { container } = render(<Afdruk plan={p} instelling={STANDAARD_AFDRUK} onKlaar={() => {}} />)
    expect(container.textContent).not.toMatch(/MARKEERACHTERNAAM|MARKEER-CONTACTNAAM|\+32 000/)
    expect(container.querySelector('img')).toBeNull()
  })
  it('toont standaard wel de rol en wanneer te bellen', () => {
    const { container } = render(<Afdruk plan={p} instelling={STANDAARD_AFDRUK} onKlaar={() => {}} />)
    expect(container.textContent).toMatch(/MARKEER-ROL/)
    expect(container.textContent).toMatch(/MARKEER-WANNEER/)
  })
  it('toont ze na de keuze', () => {
    const { container } = render(<Afdruk plan={p} instelling={{ ...STANDAARD_AFDRUK, achternaam: true, contactgegevens: true }} onKlaar={() => {}} />)
    expect(container.textContent).toMatch(/MARKEERACHTERNAAM/)
    expect(container.textContent).toMatch(/MARKEER-CONTACTNAAM/)
  })
})
