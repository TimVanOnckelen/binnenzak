import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { NoticeProvider, NoticeSlot } from '@binnenzak/ui'
import { PlanEditor } from './PlanEditor'
import { t } from '../i18n'
import { isValidPayloadV1 } from '../format/validate'
import type { SignaleringsplanPayload } from '../format/types'
import css from '../app.css?raw'

/*
 * #181, #222: contactpersonen per fase. "Wie bellen" is de laatste kolom van de matrix; een contactpersoon bewerk je in een
 * kleine dialoog. "Zonder muis": alleen focus() en toetsgebeurtenissen.
 */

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
  // jsdom kent <dialog>.showModal en close niet.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open') }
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
const dialoog = () => host.querySelector('dialog')
const veld = (label: string) => [...dialoog()!.querySelectorAll('label')].find((l) => l.textContent === label)!.control as HTMLInputElement
const dialoogKnop = (naam: string) => [...dialoog()!.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === naam || b.textContent?.trim() === naam)!
/** De eerste "＋ contact" in de matrix (de fase "groen"), of die van een andere fase. */
const toevoegKnop = (fase = 0) => host.querySelectorAll<HTMLButtonElement>('[data-contact-toevoegen]')[fase]!
const tik = async (el: HTMLElement) => act(async () => el.click())
const meldingen = () => document.querySelector('.notices')?.textContent ?? ''
const wacht = () => act(async () => new Promise((r) => setTimeout(r, 5)))
const sluit = async () => {
  await act(async () => void dialoog()!.dispatchEvent(new Event('cancel', { cancelable: true })))
  await wacht()
}
/** De knop "Terugzetten" in de melding na het verwijderen. */
const terugKnop = () => [...document.querySelectorAll('.notices button')].find((b) => /terugzetten/i.test(b.textContent ?? '') && !b.getAttribute('aria-label'))
const contactKnoppen = () => [...host.querySelectorAll<HTMLButtonElement>('.contact-kaart')]
async function voegToe(rol: string, fase = 0) {
  await toets(toevoegKnop(fase), 'Enter')
  await typ(veld(t('contacten.rol')), rol)
  await sluit()
}

describe('contactpersonen zonder muis', () => {
  it('toevoegen in een fase, bewerken, herordenen, verwijderen en terugzetten', async () => {
    await render()
    await toets(toevoegKnop(2), 'Enter')
    await wacht()
    // De dialoog opent met de rol, en de contactpersoon staat meteen in de fase waar je op "＋ contact" tikte.
    expect(dialoog()!.hasAttribute('open')).toBe(true)
    expect(document.activeElement).toBe(veld(t('contacten.rol')))
    expect(laatste.contacten[0]!.faseIds).toEqual([uuid(12)])
    await typ(veld(t('contacten.rol')), 'Mama')
    await typ(veld(t('contacten.persoonsnaam')), NAAM)
    await typ(veld(t('contacten.telefoon')), NUMMER)
    await typ(veld(t('contacten.wanneer')), 'Bij rood')
    await tik(dialoog()!.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1]!)
    expect(laatste.contacten[0]).toMatchObject({ rol: 'Mama', naam: NAAM, telefoon: NUMMER, wanneer: 'Bij rood', faseIds: [uuid(12), uuid(11)] })
    await sluit()
    // Een contact staat in elke fase waarin het getoond wordt, met de rol in het vet en "wanneer" eronder.
    expect(contactKnoppen()).toHaveLength(2)
    expect(contactKnoppen()[0]!.querySelector('strong')?.textContent).toBe('Mama')
    expect(contactKnoppen()[0]!.textContent).toContain('Bij rood')

    await voegToe('Nachtdienst')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Mama', 'Nachtdienst'])
    // Een klik op een contact opent dezelfde dialoog om te bewerken; Omhoog herordent.
    await toets(contactKnoppen().find((b) => b.textContent?.includes('Nachtdienst'))!, 'Enter')
    expect(veld(t('contacten.rol')).value).toBe('Nachtdienst')
    await toets(dialoogKnop(`${t('editor.omhoog')}: ${t('contacten.naam', { n: 2 })}`), 'Enter')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Nachtdienst', 'Mama'])
    expect(dialoogKnop(`${t('editor.omhoog')}: ${t('contacten.naam', { n: 1 })}`).getAttribute('aria-disabled')).toBe('true')

    await toets(dialoogKnop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    await wacht()
    expect(dialoog()).toBeNull()
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Mama'])
    expect(meldingen()).toContain(t('contacten.verwijderd', { n: 1 }))
    expect(document.activeElement).not.toBe(document.body)
    await toets(terugKnop()!, 'Enter')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Nachtdienst', 'Mama'])
    expect(isValidPayloadV1(laatste)).toBe(true)
    // Alles is met het toetsenbord te bedienen: geen slepen.
    expect(host.querySelector('[draggable]')).toBeNull()
  })

  it('een contactpersoon waar niets in staat, verdwijnt als je de dialoog sluit', async () => {
    await render()
    await toets(toevoegKnop(), 'Enter')
    expect(laatste.contacten).toHaveLength(1)
    await sluit()
    expect(laatste.contacten).toHaveLength(0)
    expect(document.activeElement).toBe(toevoegKnop())
  })

  it('een ongeldig nummer komt niet in het plan en de fout noemt het nummer niet', async () => {
    await render()
    await toets(toevoegKnop(), 'Enter')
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
    await toets(toevoegKnop(), 'Enter')
    await typ(veld(t('contacten.persoonsnaam')), NAAM)
    await typ(veld(t('contacten.telefoon')), NUMMER)
    const labels = () => [...host.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join(' ')
    expect(labels()).not.toContain(NAAM)
    await toets(dialoogKnop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    await toets(terugKnop()!, 'Enter')
    // Naam en nummer staan als tekst in de matrix (dat is de bedoeling), nooit in een melding of aria-label.
    expect(contactKnoppen()[0]!.textContent).toContain(NAAM)
    for (const tekst of [meldingen(), labels()]) {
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
    for (const rol of ['Mama', 'Papa', 'Nachtdienst']) await voegToe(rol)
    await toets(contactKnoppen()[0]!, 'Enter')
    await typ(veld(t('contacten.telefoon')), NUMMER)
    await sluit()
    const voor = laatste.contacten
    // Eerst contactpersoon 1, daarna "per ongeluk" de nieuwe contactpersoon 1 (Papa).
    for (let i = 0; i < 2; i++) {
      await toets(contactKnoppen()[0]!, 'Enter')
      await toets(dialoogKnop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
      await wacht()
    }
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Nachtdienst'])
    await toets(terugKnop()!, 'Enter')
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Papa', 'Nachtdienst'])
    // De melding zegt dat er nog een terug te zetten is.
    expect(meldingen()).toContain(t('contacten.terugzettenAantal', { n: 1 }))
    await toets([...document.querySelectorAll('.notices button')].find((b) => b.textContent === t('contacten.terugzettenAantal', { n: 1 }))!, 'Enter')
    // Alles terug op de oude plaats, met naam en nummer.
    expect(laatste.contacten).toEqual(voor)
    expect(meldingen()).not.toContain(t('contacten.terugzettenAantal', { n: 1 }))
  })

  it('terugzetten draait latere wijzigingen niet terug', async () => {
    await render()
    await voegToe('Mama')
    await toets(contactKnoppen()[0]!, 'Enter')
    await toets(dialoogKnop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    await wacht()
    // Na het verwijderen verandert er nog iets aan het plan; "Terugzetten" gebruikt het plan van nu.
    await toets(host.querySelector('.fase-toevoegen button')!, 'Enter')
    expect(laatste.fasen).toHaveLength(4)
    await toets(terugKnop()!, 'Enter')
    expect(laatste.fasen).toHaveLength(4)
    expect(laatste.contacten.map((c) => c.rol)).toEqual(['Mama'])
  })

  it('een verwijderde contactpersoon komt nooit terug in een ander plan', async () => {
    await render()
    await toets(toevoegKnop(), 'Enter')
    await typ(veld(t('contacten.persoonsnaam')), NAAM)
    await toets(dialoogKnop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    await wacht()
    const terug = terugKnop()
    expect(terug).toBeTruthy()
    // Een ander plan wordt geopend in dezelfde editor; de (nog zichtbare) melding vindt niets meer.
    await act(async () => houder.zetPlan(nieuwPlan(uuid(2))))
    await toets(terug!, 'Enter')
    expect(laatste.contacten).toHaveLength(0)
    expect(host.textContent).not.toContain(NAAM)
  })

  it('een ongeldig nummer blijft na het verlaten van het veld staan, met de fout, en wordt aangekondigd', async () => {
    await render()
    await toets(toevoegKnop(), 'Enter')
    await typ(veld(t('contacten.telefoon')), '+32 000 12 34 56')
    const slecht = '0477 12 34 5a'
    await typ(veld(t('contacten.telefoon')), slecht)
    await act(async () => veld(t('contacten.telefoon')).blur())
    const input = veld(t('contacten.telefoon'))
    // Niet stil terug naar het oude nummer: de tekst en de fout blijven tot het nummer klopt.
    expect(input.value).toBe(slecht)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toContain('-error')
    // De fout wordt aangekondigd in de meldingenzone (live region, ook in de dialoog), zonder het nummer.
    expect(meldingen() + (dialoog()!.querySelector('.notices')?.textContent ?? '')).toContain(t('contacten.telefoonFoutMelding', { n: 1 }))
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

  it('de dialoog is één benoemde groep met al zijn velden en fasen, en een titel met alleen het volgnummer', async () => {
    await render()
    await toets(toevoegKnop(), 'Enter')
    await typ(veld(t('contacten.persoonsnaam')), NAAM)
    const d = dialoog()!
    expect(d.getAttribute('aria-labelledby')).toBeTruthy()
    expect(document.getElementById(d.getAttribute('aria-labelledby')!)!.textContent).toBe(t('contacten.naam', { n: 1 }))
    const groep = d.querySelector('[role="group"][aria-label]')!
    expect(groep.getAttribute('aria-label')).toBe(t('contacten.naam', { n: 1 }))
    expect(groep.querySelectorAll('input:not([type=checkbox])')).toHaveLength(4)
    expect(groep.querySelector('fieldset.contact-fasen')).toBeTruthy()
    expect(groep.querySelectorAll('input[type=checkbox]')).toHaveLength(3)
    expect(d.textContent).not.toContain(`${t('contacten.naam', { n: 1 })} ${NAAM}`)
  })

  it('de editor stopt bij 20 contactpersonen', async () => {
    await render()
    for (let i = 0; i < 21; i++) {
      await toets(toevoegKnop(), 'Enter')
      if (dialoog()) await typ(veld(t('contacten.rol')), `Rol ${i}`)
      if (dialoog()) await sluit()
    }
    expect(laatste.contacten).toHaveLength(20)
    expect(toevoegKnop().getAttribute('aria-disabled')).toBe('true')
    expect(host.textContent).toContain(t('contacten.vol'))
  })

  it('tikdoelen zijn minstens 44 px en de velden passen vanaf 360 px', () => {
    expect(css).toMatch(/\.editor-velden \.field-input \{ min-height: 44px/)
    expect(css).toMatch(/\.sp-dialoog-acties \.btn \{ min-height: 44px/)
    expect(css).toMatch(/\.contact-fasen \.check \{ min-height: 44px/)
    expect(css).toMatch(/minmax\(min\(100%, 200px\), 1fr\)/)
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
      await toets(toevoegKnop(), 'Enter')
      await typ(veld(t('contacten.persoonsnaam')), NAAM)
      await typ(veld(t('contacten.telefoon')), NUMMER)
      await tik(dialoog()!.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[0]!)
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
    await toets(toevoegKnop(), 'Enter')
    await typ(veld(t('contacten.telefoon')), '+')
    expect(veld(t('contacten.telefoon')).getAttribute('aria-invalid')).toBeNull()
    await typ(veld(t('contacten.telefoon')), '(')
    expect(veld(t('contacten.telefoon')).getAttribute('aria-invalid')).toBeNull()
    await act(async () => veld(t('contacten.telefoon')).blur())
    expect(veld(t('contacten.telefoon')).getAttribute('aria-invalid')).toBe('true')
    const meld = () => document.body.textContent ?? ''
    expect(meld()).toContain(t('contacten.telefoonFoutMelding', { n: 1 }))
    // Verbeteren haalt ook de melding weg.
    await typ(veld(t('contacten.telefoon')), '(02) 123')
    await act(async () => veld(t('contacten.telefoon')).blur())
    expect(veld(t('contacten.telefoon')).getAttribute('aria-invalid')).toBeNull()
    expect(meld()).not.toContain(t('contacten.telefoonFoutMelding', { n: 1 }))
  })

  it('terugzetten op het maximum van 20 doet niets en zegt waarom', async () => {
    await render()
    for (let i = 0; i < 20; i++) await voegToe(`Rol ${i}`)
    await toets(contactKnoppen()[0]!, 'Enter')
    await toets(dialoogKnop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
    await voegToe('Nieuw')
    expect(laatste.contacten).toHaveLength(20)
    await toets(terugKnop()!, 'Enter')
    expect(laatste.contacten).toHaveLength(20)
    expect(meldingen()).toContain(t('contacten.vol'))
  })

  it('de terugzetstapel is begrensd tot 5 en wordt gewist bij een ander plan', async () => {
    await render()
    for (let i = 0; i < 7; i++) await voegToe(`Rol ${i}`)
    for (let i = 0; i < 7; i++) {
      await toets(contactKnoppen()[0]!, 'Enter')
      await toets(dialoogKnop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
      await wacht()
    }
    // Terugzetten tot de stapel op is: precies 5.
    let teruggezet = 0
    while (terugKnop() && teruggezet < 10) {
      await toets(terugKnop()!, 'Enter')
      teruggezet++
    }
    expect(teruggezet).toBe(5)
    expect(laatste.contacten).toHaveLength(5)
    // Terug naar plan A na een ander plan: de stapel is echt gewist, niet alleen verborgen.
    for (let i = 0; i < 2; i++) {
      await toets(contactKnoppen()[0]!, 'Enter')
      await toets(dialoogKnop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
      await wacht()
    }
    const eerste = laatste
    const terug = terugKnop()!
    await act(async () => houder.zetPlan(nieuwPlan(uuid(2))))
    await act(async () => houder.zetPlan(eerste))
    await toets(terug, 'Enter')
    expect(laatste).toBe(eerste)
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
      await toets(toevoegKnop(), 'Enter')
      await typ(veld(t('contacten.persoonsnaam')), NAAM)
      await toets(dialoogKnop(`${t('contacten.verwijderen')}: ${t('contacten.naam', { n: 1 })}`), 'Enter')
      await wacht()
      const terug = terugKnop()!
      expect(terug).toBeTruthy()
      await act(async () => teller.zet(1))
      await toets(terug, 'Enter')
      // In shared is er na bewaren niets meer terug te zetten; in personal wel.
      expect(laatste.contacten).toHaveLength(shared ? 0 : 1)
      act(() => root?.unmount())
      root = undefined
    }
  })
})
