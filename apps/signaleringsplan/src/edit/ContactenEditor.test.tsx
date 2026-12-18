import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { NoticeProvider, NoticeSlot } from '@binnenzak/ui'
import { PlanEditor } from './PlanEditor'
import { t } from '../i18n'
import { isValidPayloadV1 } from '../format/validate'
import type { SignaleringsplanPayload } from '../format/types'
import css from '../app.css?raw'

/* #181: contactpersonen per fase. "Zonder muis": alleen focus() en toetsgebeurtenissen. */

let root: Root | undefined
let host: HTMLElement
let laatste: SignaleringsplanPayload
/** Vervangt het plan van de houder, zoals App doet bij een ander geopend plan. */
const houder: { zetPlan: (p: SignaleringsplanPayload) => void } = { zetPlan: () => {} }
const NAAM = 'GEHEIME-NAAM-Pietersen'
const NUMMER = '+32 470 12 34 56'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const nieuwPlan = (kopId = uuid(1)): SignaleringsplanPayload => ({
  kop: { id: kopId, voornaam: '' },
  fasen: ['groen', 'oranje', 'rood'].map((toon, i) => ({ id: uuid(10 + i), naam: toon, toon: toon as 'groen', signalen: [], doen: [], nietDoen: [], triggers: [] })),
  contacten: [],
})

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.unstubAllGlobals()
})

function Houder({ start }: { start: SignaleringsplanPayload }) {
  const [plan, setPlan] = useState(start)
  useEffect(() => {
    houder.zetPlan = setPlan
  }, [])
  return (
    <NoticeProvider regionLabel="Meldingen">
      <NoticeSlot />
      <PlanEditor plan={plan} readOnly={false} onChange={(p) => { laatste = p; setPlan(p) }} vandaag="2026-12-18" />
    </NoticeProvider>
  )
}
async function render(start = nieuwPlan()) {
  laatste = start
  root = createRoot(host)
  await act(async () => root!.render(<Houder start={start} />))
}
async function toets(el: Element, key: string) {
  ;(el as HTMLElement).focus()
  await act(async () => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    el.dispatchEvent(e)
    if (!e.defaultPrevented && (key === 'Enter' || key === ' ') && el instanceof HTMLButtonElement && !el.disabled) el.click()
  })
}
async function typ(el: HTMLInputElement, waarde: string) {
  el.focus()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, waarde)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const sectie = () => host.querySelector('.contacten-kaart') as HTMLElement
const knop = (naam: string) => [...sectie().querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === naam || b.textContent?.trim() === naam)!
const veld = (label: string, n = 0) => [...sectie().querySelectorAll('label')].filter((l) => l.textContent === label)[n]!.control as HTMLInputElement
const tik = async (el: HTMLElement) => act(async () => el.click())
const meldingen = () => document.querySelector('.notices')?.textContent ?? ''
const wacht = () => act(async () => new Promise((r) => setTimeout(r, 5)))

describe('contactpersonen zonder muis', () => {
  it('toevoegen, bewerken, herordenen, verwijderen en terugzetten', async () => {
    await render()
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    await wacht()
    expect(document.activeElement).toBe(veld(t('contacten.rol')))
    await typ(veld(t('contacten.rol')), 'Mama')
    await typ(veld(t('contacten.persoonsnaam')), NAAM)
    await typ(veld(t('contacten.telefoon')), NUMMER)
    await typ(veld(t('contacten.wanneer')), 'Bij rood')
    await tik(sectie().querySelectorAll<HTMLInputElement>('input[type=checkbox]')[2]!)
    expect(laatste.contacten[0]).toMatchObject({ rol: 'Mama', naam: NAAM, telefoon: NUMMER, wanneer: 'Bij rood', faseIds: [uuid(12)] })

    await toets(knop(t('contacten.toevoegen')), ' ')
    await typ(veld(t('contacten.rol'), 1), 'Nachtdienst')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Mama', 'Nachtdienst'])
    await toets(knop(`${t('editor.omhoog')}: ${t('contacten.naam', { n: 2 })}`), 'Enter')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Nachtdienst', 'Mama'])
    await wacht()
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`${t('editor.omhoog')}: ${t('contacten.naam', { n: 1 })}`)

    await toets(knop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Mama'])
    await wacht()
    expect(document.activeElement).toBe(knop(t('contacten.terugzetten')))
    await toets(knop(t('contacten.terugzetten')), 'Enter')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Nachtdienst', 'Mama'])
    expect(isValidPayloadV1(laatste)).toBe(true)
    // Alles is met het toetsenbord te bedienen: geen slepen.
    expect(host.querySelector('[draggable]')).toBeNull()
  })

  it('een ongeldig nummer komt niet in het plan en de fout noemt het nummer niet', async () => {
    await render()
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    await typ(veld(t('contacten.telefoon')), '+32 000 12 34 56')
    const slecht = '0470abc789'
    await typ(veld(t('contacten.telefoon')), slecht)
    const input = veld(t('contacten.telefoon'))
    expect(laatste.contacten[0]!.telefoon).toBe('+32 000 12 34 56')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const fout = document.getElementById(input.getAttribute('aria-describedby')!.split(' ').find((i) => i.endsWith('-error'))!)!
    expect(fout.textContent).toBe(t('contacten.telefoonFout'))
    expect(fout.textContent).not.toContain('0477')
    expect(fout.textContent).not.toContain('0470')
    expect(fout.textContent).not.toContain(slecht)
  })

  it('geen naam of nummer in meldingen of aria-labels, en geen netwerkverzoek', async () => {
    const fetchMock = vi.fn()
    const xhr = vi.fn()
    const beacon = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('XMLHttpRequest', xhr)
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
    await render()
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    await typ(veld(t('contacten.persoonsnaam')), NAAM)
    await typ(veld(t('contacten.telefoon')), NUMMER)
    await toets(knop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    await toets(knop(t('contacten.terugzetten')), 'Enter')
    const labels = [...host.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join(' ')
    for (const tekst of [meldingen(), labels]) {
      expect(tekst).not.toContain(NAAM)
      expect(tekst).not.toContain('470')
    }
    for (const input of host.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])')) expect(input.autocomplete).toBe('off')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    expect(beacon).not.toHaveBeenCalled()
  })

  it('ongedaan maken onthoudt elke verwijderde contactpersoon, niet alleen de laatste', async () => {
    await render()
    for (const rol of ['Mama', 'Papa', 'Nachtdienst']) {
      await toets(knop(t('contacten.toevoegen')), 'Enter')
      await typ(veld(t('contacten.rol'), laatste.contacten.length - 1), rol)
    }
    await typ(veld(t('contacten.telefoon'), 0), NUMMER)
    const voor = laatste.contacten
    // Eerst contactpersoon 1, daarna "per ongeluk" de nieuwe contactpersoon 1 (Papa).
    await toets(knop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    await toets(knop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Nachtdienst'])
    await wacht()
    const terug = () => [...sectie().querySelectorAll('button')].find((b) => b.textContent?.includes(t('contacten.terugzetten')))!
    expect(document.activeElement).toBe(terug())
    await toets(terug(), 'Enter')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Papa', 'Nachtdienst'])
    await toets(terug(), 'Enter')
    // Alles terug op de oude plaats, met naam en nummer.
    expect(laatste.contacten).toEqual(voor)
    expect(terug()).toBeUndefined()
  })

  it('een verwijderde contactpersoon komt nooit terug in een ander plan', async () => {
    await render()
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    await typ(veld(t('contacten.persoonsnaam')), NAAM)
    await toets(knop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    expect(knop(t('contacten.terugzetten'))).toBeTruthy()
    // Een ander plan wordt geopend in dezelfde editor.
    await act(async () => houder.zetPlan(nieuwPlan(uuid(2))))
    expect([...sectie().querySelectorAll('button')].some((b) => b.textContent?.includes(t('contacten.terugzetten')))).toBe(false)
    expect(host.textContent).not.toContain(NAAM)
  })

  it('een ongeldig nummer blijft na het verlaten van het veld staan, met de fout, en wordt aangekondigd', async () => {
    await render()
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    await typ(veld(t('contacten.telefoon')), '+32 000 12 34 56')
    const slecht = '0477 12 34 5a'
    await typ(veld(t('contacten.telefoon')), slecht)
    await act(async () => veld(t('contacten.telefoon')).blur())
    const input = veld(t('contacten.telefoon'))
    // Niet stil terug naar het oude nummer: de tekst en de fout blijven tot het nummer klopt.
    expect(input.value).toBe(slecht)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toContain('-error')
    // De fout wordt aangekondigd in de meldingenzone (live region), zonder het nummer.
    expect(meldingen()).toContain(t('contacten.telefoonFoutMelding', { n: 1 }))
    expect(meldingen()).not.toContain('0477')
    expect(meldingen()).not.toContain('0470')
    // Het plan houdt het laatste geldige nummer; nooit het ongeldige.
    expect(laatste.contacten[0]!.telefoon).toBe('+32 000 12 34 56')
    // Corrigeren haalt de fout weg.
    await typ(input, '+32 000 12 34 57')
    await act(async () => input.blur())
    expect(veld(t('contacten.telefoon')).getAttribute('aria-invalid')).toBeNull()
    expect(laatste.contacten[0]!.telefoon).toBe('+32 000 12 34 57')
  })

  it('de foutmelding zegt wat er moet in staan: minstens één cijfer en hoogstens 30 tekens', () => {
    expect(t('contacten.telefoonFout')).toMatch(/minstens één cijfer/)
    expect(t('contacten.telefoonFout')).toMatch(/hoogstens 30 tekens/)
  })

  it('de hint belooft niet dat namen en nummers het toestel niet verlaten', () => {
    expect(t('contacten.hint')).not.toMatch(/verlaten dit toestel niet/)
    expect(t('contacten.hint')).toMatch(/versleuteld/)
  })

  it('elke contactpersoon is één benoemde groep met al zijn velden, fasen en acties', async () => {
    await render()
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    const items = [...sectie().querySelectorAll('ol > li')]
    expect(items).toHaveLength(2)
    items.forEach((li, i) => {
      const groep = li.querySelector('[role="group"][aria-labelledby]')!
      expect(groep).toBeTruthy()
      expect(document.getElementById(groep.getAttribute('aria-labelledby')!)!.textContent).toBe(t('contacten.naam', { n: i + 1 }))
      // Alle velden, de fieldset met fasen en de knoppen zitten in die groep.
      expect(groep.querySelectorAll('input:not([type=checkbox])')).toHaveLength(4)
      expect(groep.querySelector('fieldset.contact-fasen')).toBeTruthy()
      expect(groep.querySelectorAll('button')).toHaveLength(3)
    })
  })

  it('de editor stopt bij 20 contactpersonen', async () => {
    await render()
    for (let i = 0; i < 21; i++) await toets(knop(t('contacten.toevoegen')), 'Enter')
    expect(laatste.contacten).toHaveLength(20)
    expect(knop(t('contacten.toevoegen')).getAttribute('aria-disabled')).toBe('true')
  })

  it('tikdoelen zijn minstens 44 px en de velden passen vanaf 360 px', () => {
    expect(css).toMatch(/\.editor-velden \.field-input, \.editor-kaart input \{ min-height: 44px/)
    expect(css).toMatch(/\.btn-klein \{ min-height: 44px; min-width: 44px/)
    expect(css).toMatch(/\.contact-fasen \.check \{ min-height: 44px/)
    expect(css).toMatch(/minmax\(min\(100%, 220px\), 1fr\)/)
  })
})

describe('contactpersonen: nazorg na review (#181)', () => {
  it('geen enkel netwerkkanaal bij invoeren en tonen, en geen img, link of externe URL in de DOM', async () => {
    const stubs = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Image'].map((naam) => {
      const mock = vi.fn()
      vi.stubGlobal(naam, mock)
      return mock
    })
    const beacon = vi.fn()
    const oud = Object.getOwnPropertyDescriptor(navigator, 'sendBeacon')
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
    try {
      await render()
      await toets(knop(t('contacten.toevoegen')), 'Enter')
      await typ(veld(t('contacten.persoonsnaam')), NAAM)
      await typ(veld(t('contacten.telefoon')), NUMMER)
      await tik(sectie().querySelectorAll<HTMLInputElement>('input[type=checkbox]')[0]!)
      expect(host.querySelector('img, link, iframe, object, embed, video, audio, source')).toBeNull()
      expect(host.innerHTML).not.toMatch(/https?:\/\/|\/\/[a-z0-9-]+\.[a-z]/i)
      expect(host.querySelector('[src], [srcset], [style*="url("]')).toBeNull()
      for (const mock of stubs) expect(mock).not.toHaveBeenCalled()
      expect(beacon).not.toHaveBeenCalled()
    } finally {
      if (oud) Object.defineProperty(navigator, 'sendBeacon', oud)
      else delete (navigator as { sendBeacon?: unknown }).sendBeacon
    }
  })

  it('een eerste plus of haakje is geen fout tijdens het typen; een nummer zonder cijfer wel bij het verlaten', async () => {
    await render()
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    await typ(veld(t('contacten.telefoon')), '+')
    expect(veld(t('contacten.telefoon')).getAttribute('aria-invalid')).toBeNull()
    await typ(veld(t('contacten.telefoon')), '(')
    expect(veld(t('contacten.telefoon')).getAttribute('aria-invalid')).toBeNull()
    await act(async () => veld(t('contacten.telefoon')).blur())
    expect(veld(t('contacten.telefoon')).getAttribute('aria-invalid')).toBe('true')
    expect(meldingen()).toContain(t('contacten.telefoonFoutMelding', { n: 1 }))
    // Verbeteren haalt ook de melding weg.
    await typ(veld(t('contacten.telefoon')), '(02) 123')
    await act(async () => veld(t('contacten.telefoon')).blur())
    expect(veld(t('contacten.telefoon')).getAttribute('aria-invalid')).toBeNull()
    expect(meldingen()).not.toContain(t('contacten.telefoonFoutMelding', { n: 1 }))
  })

  it('de terugzetknop blijft focusbaar (aria-disabled) als het maximum bereikt is', async () => {
    await render()
    for (let i = 0; i < 20; i++) await toets(knop(t('contacten.toevoegen')), 'Enter')
    await toets(knop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    const terug = knop(t('contacten.terugzetten'))
    expect(terug.hasAttribute('disabled')).toBe(false)
    expect(terug.getAttribute('aria-disabled')).toBe('true')
    await toets(terug, 'Enter')
    expect(laatste.contacten).toHaveLength(20)
  })

  it('de terugzetstapel is begrensd tot 5 en wordt gewist bij een ander plan', async () => {
    await render()
    for (let i = 0; i < 7; i++) await toets(knop(t('contacten.toevoegen')), 'Enter')
    for (let i = 0; i < 7; i++) await toets(knop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    expect(knop(t('contacten.terugzettenAantal', { n: 5 }))).toBeTruthy()
    // Terug naar plan A na een ander plan: de stapel is echt gewist, niet alleen verborgen.
    const eerste = laatste
    await act(async () => houder.zetPlan(nieuwPlan(uuid(2))))
    await act(async () => houder.zetPlan(eerste))
    expect([...sectie().querySelectorAll('button')].some((b) => b.textContent?.includes(t('contacten.terugzetten')))).toBe(false)
  })

  it('in shared wist een geslaagd bewaren de terugzetstapel; in personal niet', async () => {
    for (const shared of [true, false]) {
      const teller = { zet: undefined as unknown as (n: number) => void }
      function Wrap() {
        const [n, setN] = useState(0)
        const [plan, setPlan] = useState(nieuwPlan())
        useEffect(() => { teller.zet = setN }, [])
        return (
          <NoticeProvider regionLabel="Meldingen">
            <NoticeSlot />
            <PlanEditor plan={plan} readOnly={false} onChange={(p) => { laatste = p; setPlan(p) }} shared={shared} bewaardTeller={n} />
          </NoticeProvider>
        )
      }
      root = createRoot(host)
      await act(async () => root!.render(<Wrap />))
      await toets(knop(t('contacten.toevoegen')), 'Enter')
      await typ(veld(t('contacten.persoonsnaam')), NAAM)
      await toets(knop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
      expect(knop(t('contacten.terugzetten'))).toBeTruthy()
      await act(async () => teller.zet(1))
      const aanwezig = [...sectie().querySelectorAll('button')].some((b) => b.textContent?.includes(t('contacten.terugzetten')))
      expect(aanwezig).toBe(!shared)
      act(() => root?.unmount())
      root = undefined
    }
  })
})
