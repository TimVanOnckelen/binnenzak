import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { NoticeProvider, NoticeSlot } from '@binnenzak/ui'
import type { Editor } from '@tiptap/react'
import { PlanEditor } from './PlanEditor'
import { AUTOSCROLL_MAX, AUTOSCROLL_STAP_VAST, autoscrollStap } from './sleep'
import { t } from '../i18n'
import { isValidPayloadV1 } from '../format/validate'
import { LIJSTEN, TONEN, type SignaleringsplanPayload } from '../format/types'
import { toonNaam, toonVorm } from './toonTeksten'
import { TOON_VORM } from './toonVormen'
import { sanitizeItems } from '../format/signaleringsplan'
import css from '../app.css?raw'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * #180: de editor voor plankop en fasen. "Zonder muis" betekent hier: alleen focus() en toets-
 * gebeurtenissen. Een Enter of spatie op een knop activeert hem zoals de browser dat doet (jsdom
 * doet dat niet zelf); tekst in een veld gaat via een input-gebeurtenis; tekst in de editor via de
 * invoeropdracht van tiptap, omdat jsdom geen echte tekstinvoer in contenteditable kent.
 */

let root: Root | undefined
let host: HTMLElement
let laatste: SignaleringsplanPayload

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const nieuwPlan = (): SignaleringsplanPayload => ({
  kop: { id: uuid(1), voornaam: '' },
  fasen: ['groen', 'oranje', 'rood'].map((toon, i) => ({
    id: uuid(10 + i),
    naam: toon,
    toon: toon as 'groen',
    signalen: [],
    doen: [],
    nietDoen: [],
    triggers: [],
  })),
  contacten: [],
})

beforeAll(() => {
  // jsdom kent geen layout; ProseMirror vraagt om de plaats van de cursor.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  // pasteHTML van ProseMirror maakt een ClipboardEvent; jsdom heeft er geen.
  vi.stubGlobal('ClipboardEvent', class extends Event {})
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.unstubAllGlobals()
})

function Houder({ start, readOnly }: { start: SignaleringsplanPayload; readOnly: boolean }) {
  const [plan, setPlan] = useState(start)
  return (
    <NoticeProvider regionLabel="Meldingen">
      <NoticeSlot />
      <PlanEditor plan={plan} readOnly={readOnly} onChange={(p) => {
          laatste = p
          setPlan(p)
        }} vandaag="2026-12-18" />
    </NoticeProvider>
  )
}

async function render(start = nieuwPlan(), readOnly = false) {
  laatste = start
  root = createRoot(host)
  await act(async () => root!.render(<Houder start={start} readOnly={readOnly} />))
}

/** Toets op een element, en bij Enter of spatie op een knop de activering die de browser doet. */
async function toets(el: Element, key: string, init: KeyboardEventInit = {}) {
  ;(el as HTMLElement).focus()
  await act(async () => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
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

const knop = (naam: string) => [...host.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === naam || b.textContent?.trim() === naam)!
const veld = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent === label)!.control as HTMLInputElement
const editorEl = () => host.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }
const meldingen = () => document.querySelector('.notices')?.textContent ?? ''

async function inEditor(fn: (e: Editor) => void) {
  await act(async () => fn(editorEl().editor))
}

const lijstEls = () => [...host.querySelectorAll<HTMLElement>('.editor-lijst')]
const lijstKnop = (lijst: HTMLElement, naam: string) => [...lijst.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith(naam) || b.textContent?.startsWith(naam))!

async function voegItemToe(lijst: HTMLElement, tekst: string) {
  await toets(lijstKnop(lijst, t('editor.itemToevoegen', { lijst: lijst.querySelector('h3')!.textContent! })), ' ')
  await inEditor((e) => e.commands.insertContent(tekst))
  await toets(editorEl(), 'Escape')
}

describe('zonder muis een volledig plan maken', () => {
  it('plankop, drie fasen en alle soorten lijstinhoud, en het resultaat is een geldig plan', async () => {
    await render()
    await typ(veld(t('editor.voornaam')), 'Sam')
    await typ(veld(t('editor.achternaam')), 'Peeters')
    await typ(veld(t('editor.opgesteldOp')), '2026-12-01')
    await typ(veld(t('editor.evaluatieOp')), '2027-03-01')
    await typ(veld(t('editor.opgesteldDoor')), 'Team Vlinder')
    await typ(veld(t('editor.omschrijving')), 'Rustig en kalm')

    const lijsten = lijstEls()
    expect(lijsten).toHaveLength(12)
    for (const [i, lijst] of lijsten.entries()) await voegItemToe(lijst, `Tekst ${i}`)
    // Een tweede item met vet (Ctrl+B) in de eerste lijst.
    await toets(lijstKnop(lijstEls()[0]!, t('editor.itemToevoegen', { lijst: t('editor.lijst.signalen') })), 'Enter')
    await toets(editorEl(), 'b', { ctrlKey: true })
    await inEditor((e) => e.commands.insertContent('vet'))
    await toets(editorEl(), 'Escape')

    expect(laatste.kop).toMatchObject({ voornaam: 'Sam', achternaam: 'Peeters', opgesteldOp: '2026-12-01', evaluatieOp: '2027-03-01', opgesteldDoor: 'Team Vlinder' })
    expect(laatste.fasen).toHaveLength(3)
    expect(laatste.fasen[0]!.omschrijving).toBe('Rustig en kalm')
    for (const fase of laatste.fasen) for (const l of LIJSTEN) expect(fase[l].length).toBeGreaterThanOrEqual(1)
    expect(laatste.fasen[0]!.signalen.map((i) => i.html)).toEqual(['<p>Tekst 0</p>', '<p><strong>vet</strong></p>'])
    expect(isValidPayloadV1(laatste)).toBe(true)
    // Na sluiten staat de focus weer op de knop van het item, niet op <body>.
    await act(async () => new Promise((r) => setTimeout(r, 5)))
    expect(document.activeElement).not.toBe(document.body)
  })

  it('verplaatsen kan met knoppen: er is nergens slepen (WCAG 2.5.7)', async () => {
    await render()
    const lijst = lijstEls()[0]!
    await voegItemToe(lijst, 'Eerste')
    await voegItemToe(lijstEls()[0]!, 'Tweede')
    const naam = (n: number) => t('editor.itemNaam', { lijst: t('editor.lijst.signalen'), n })
    await toets(knop(`${t('editor.omhoog')}: ${naam(2)}`), 'Enter')
    expect(laatste.fasen[0]!.signalen.map((i) => i.html)).toEqual(['<p>Tweede</p>', '<p>Eerste</p>'])
    await toets(knop(`${t('editor.omlaag')}: ${naam(1)}`), 'Enter')
    expect(laatste.fasen[0]!.signalen.map((i) => i.html)).toEqual(['<p>Eerste</p>', '<p>Tweede</p>'])
    expect(host.querySelector('[draggable]')).toBeNull()
  })
})

describe('fasen', () => {
  // Aangepast aan B-62 en B-66 (PO): het oude criterium "een fase kan niet verwijderd worden" geldt niet meer.
  it('hernoemen kan binnen de limieten', async () => {
    await render()
    const naamVeld = () => veld(t('editor.faseNaam'))
    expect(naamVeld().maxLength).toBe(40)
    await typ(naamVeld(), 'Rustig')
    expect(laatste.fasen[0]!.naam).toBe('Rustig')
    // Leeg: niet in het plan, wel een uitleg bij het veld.
    await typ(naamVeld(), '')
    expect(laatste.fasen[0]!.naam).toBe('Rustig')
    expect(naamVeld().getAttribute('aria-invalid')).toBe('true')
    expect(host.textContent).toContain(t('editor.naamLeeg'))
    // Te lang (de browser kapt een getypte naam af; een geplakte of ingevulde niet).
    await typ(naamVeld(), 'a'.repeat(41))
    expect(laatste.fasen[0]!.naam).toBe('Rustig')
    expect(host.textContent).toContain(t('editor.naamTeLang'))
    await typ(naamVeld(), 'a'.repeat(40))
    expect(laatste.fasen[0]!.naam).toBe('a'.repeat(40))
    expect(laatste.fasen).toHaveLength(3)
    expect(isValidPayloadV1(laatste)).toBe(true)
  })
})

describe('geplakte tekst', () => {
  const word = `<html><head><style>p.MsoNormal{color:red}</style><script>alert(1)</script></head><body>
<!--StartFragment--><p class="MsoNormal" style="color:red"><b>Vet</b> en <i>cursief</i> <span style="font-size:20pt">tekst</span>
<img src="https://example.test/track.png"><img src="file:///C:/foto.png" alt="x"></p>
<h1 onclick="alert(1)">Kop</h1><a href="https://example.test">link</a><!--EndFragment--></body></html>`

  it('wordt opgeschoond: vet en cursief blijven, scripts, stijlen en afbeeldingen niet', async () => {
    await render()
    await toets(lijstKnop(lijstEls()[0]!, t('editor.itemToevoegen', { lijst: t('editor.lijst.signalen') })), 'Enter')
    await inEditor((e) => e.view.pasteHTML(word))
    const html = laatste.fasen[0]!.signalen[0]!.html
    expect(html).toContain('<strong>Vet</strong>')
    expect(html).toContain('<em>cursief</em>')
    expect(html).toContain('tekst')
    expect(html).toContain('Kop')
    expect(html).toContain('link')
    expect(html).not.toMatch(/<(script|style|img|a|h1|span)\b|style=|class=|onclick|href|src=|example\.test|alert|color:red|MsoNormal/i)
    // Ook in de editor zelf staat niets van dat alles.
    expect(editorEl().innerHTML).not.toMatch(/<(script|style|img|a|h1|span)\b|style=|example\.test/i)
    expect(isValidPayloadV1(sanitizeItems(laatste))).toBe(true)
  })

  it('een tekst die het item te lang maakt, wordt geweigerd met een melding en nooit afgekapt', async () => {
    await render()
    await toets(lijstKnop(lijstEls()[0]!, t('editor.itemToevoegen', { lijst: t('editor.lijst.signalen') })), 'Enter')
    await inEditor((e) => e.view.pasteHTML('<p>kort</p>'))
    await inEditor((e) => e.view.pasteHTML(`<p>${'x'.repeat(300)}</p>`))
    await act(async () => new Promise((r) => setTimeout(r, 5)))
    expect(laatste.fasen[0]!.signalen[0]!.html).toBe('<p>kort</p>')
    expect(meldingen()).toContain(t('editor.plakTeLang'))
  })

  it('de teller verschijnt boven 250 tekens en de limiet van 300 houdt', async () => {
    await render()
    await toets(lijstKnop(lijstEls()[0]!, t('editor.itemToevoegen', { lijst: t('editor.lijst.signalen') })), 'Enter')
    expect(host.querySelector('.item-teller')).toBeNull()
    await inEditor((e) => e.commands.insertContent('x'.repeat(260)))
    expect(host.querySelector('.item-teller')?.textContent).toBe(t('editor.teller', { n: 260, max: 300 }))
    expect(host.querySelector('[role="status"].sr-only')?.textContent).toBe(t('editor.tellerBijna', { max: 300 }))
    await inEditor((e) => e.commands.insertContent('y'.repeat(60)))
    expect(laatste.fasen[0]!.signalen[0]!.html).toBe(`<p>${'x'.repeat(260)}</p>`)
  })
})

describe('alleen-lezen', () => {
  it('alle bewerkvelden en knoppen zijn uitgeschakeld en een uitleg zegt waarom', async () => {
    const plan = nieuwPlan()
    plan.fasen[0]!.signalen.push({ id: uuid(100), html: '<p>Iets</p>' })
    await render(plan, true)
    expect(host.textContent).toContain(t('editor.alleenLezen'))
    // Uitzondering: in- en uitklappen van een fase wijzigt niets aan het plan.
    const velden = [...host.querySelectorAll('input, textarea, select, button:not(.fase-toggle)')]
    expect(velden.length).toBeGreaterThan(10)
    for (const v of velden) expect((v as HTMLInputElement).disabled, v.outerHTML).toBe(true)
    expect(host.querySelector('.ProseMirror')).toBeNull()
  })

  it('tegenproef: niet alleen-lezen heeft actieve velden en geen uitleg', async () => {
    await render()
    expect(host.textContent).not.toContain(t('editor.alleenLezen'))
    expect(veld(t('editor.voornaam')).disabled).toBe(false)
  })
})

describe('tikdoelen en smalle schermen', () => {
  it('knoppen en velden zijn minstens 44 px hoog en niets heeft een vaste breedte', () => {
    expect(css).toMatch(/\.btn-klein \{[^}]*min-height: 44px/)
    expect(css).toMatch(/\.rt-toolbar \.tb \{[^}]*min-height: 44px; min-width: 44px/)
    expect(css).toMatch(/\.editor-kaart input \{[^}]*min-height: 44px/)
    const editorCss = css.slice(css.indexOf('Editor voor plankop'))
    expect(editorCss).not.toMatch(/(?<!min-|max-)width: \d+px/)
    expect(editorCss).toMatch(/minmax\(min\(100%, 220px\), 1fr\)/)
  })
})

describe('verplaatsen: focus en meldingen', () => {
  const naam = (n: number, lijst = 'signalen') => t('editor.itemNaam', { lijst: t(`editor.lijst.${lijst}`), n })
  const wacht = () => act(async () => new Promise((r) => setTimeout(r, 5)))
  const planMet = (aantal: number, lijst: 'signalen' | 'doen' = 'signalen') => {
    const plan = nieuwPlan()
    for (let i = 0; i < aantal; i++) plan.fasen[0]![lijst].push({ id: uuid(100 + i), html: `<p>Item ${i}</p>` })
    return plan
  }

  it('de focus blijft op de verplaatste knop na Omhoog en na Omlaag', async () => {
    await render(planMet(3))
    const omhoog = `${t('editor.omhoog')}: ${naam(3)}`
    await toets(knop(omhoog), 'Enter')
    await wacht()
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`${t('editor.omhoog')}: ${naam(2)}`)
    const omlaag = `${t('editor.omlaag')}: ${naam(1)}`
    await toets(knop(omlaag), 'Enter')
    await wacht()
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`${t('editor.omlaag')}: ${naam(2)}`)
    expect(laatste.fasen[0]!.signalen.map((i) => i.id)).toEqual([uuid(102), uuid(100), uuid(101)])
  })

  it('meldt de nieuwe plaats, en een volgende verplaatsing in dezelfde lijst vervangt de melding', async () => {
    await render(planMet(3))
    await toets(knop(`${t('editor.omhoog')}: ${naam(3)}`), 'Enter')
    const lijst = t('editor.lijst.signalen')
    expect(meldingen()).toContain(t('editor.itemVerplaatst', { lijst, van: 3, naar: 2, totaal: 3 }))
    await toets(knop(`${t('editor.omhoog')}: ${naam(2)}`), 'Enter')
    expect(meldingen()).toContain(t('editor.itemVerplaatst', { lijst, van: 2, naar: 1, totaal: 3 }))
    expect(meldingen()).not.toContain(t('editor.itemVerplaatst', { lijst, van: 3, naar: 2, totaal: 3 }))
    expect(document.querySelectorAll('.notices .notice')).toHaveLength(1)
  })

  it('verplaatsingen in verschillende lijsten geven elk één melding', async () => {
    const plan = planMet(2)
    plan.fasen[0]!.doen.push({ id: uuid(200), html: '<p>A</p>' }, { id: uuid(201), html: '<p>B</p>' })
    await render(plan)
    const lijstNaam = (l: 'signalen' | 'doen') => t(`editor.lijst.${l}`)
    await toets(knop(`${t('editor.omlaag')}: ${naam(1)}`), 'Enter')
    await toets(knop(`${t('editor.omhoog')}: ${naam(2, 'doen')}`), 'Enter')
    expect(meldingen()).toContain(t('editor.itemVerplaatst', { lijst: lijstNaam('signalen'), van: 1, naar: 2, totaal: 2 }))
    expect(meldingen()).toContain(t('editor.itemVerplaatst', { lijst: lijstNaam('doen'), van: 2, naar: 1, totaal: 2 }))
    expect(document.querySelectorAll('.notices .notice')).toHaveLength(2)
    // Nog een verplaatsing in de eerste lijst vervangt haar melding; het aantal blijft twee.
    await toets(knop(`${t('editor.omhoog')}: ${naam(2)}`), 'Enter')
    expect(meldingen()).toContain(t('editor.itemVerplaatst', { lijst: lijstNaam('signalen'), van: 2, naar: 1, totaal: 2 }))
    expect(document.querySelectorAll('.notices .notice')).toHaveLength(2)
  })
})

describe('verwijderen met bevestiging', () => {
  beforeAll(() => {
    // jsdom kent <dialog>.showModal en close niet.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open') }
  })
  const naam = t('editor.itemNaam', { lijst: t('editor.lijst.signalen'), n: 1 })
  const wacht = () => act(async () => new Promise((r) => setTimeout(r, 5)))
  const metItem = () => {
    const plan = nieuwPlan()
    plan.fasen[0]!.signalen.push({ id: uuid(100), html: '<p>Iets</p>' })
    return plan
  }
  const dialoog = () => host.querySelector('dialog')!
  const dialoogWeg = () => host.querySelector('dialog') === null

  it('vraagt eerst, met de focus op Annuleren, en verwijdert nog niets', async () => {
    await render(metItem())
    await toets(knop(`${t('editor.verwijderen')}: ${naam}`), 'Enter')
    expect(dialoog().hasAttribute('open')).toBe(true)
    expect(dialoog().textContent).toContain(t('editor.itemVerwijderBevestiging'))
    expect((document.activeElement as HTMLElement).textContent).toBe(t('editor.annuleren'))
    expect(laatste.fasen[0]!.signalen).toHaveLength(1)
  })

  it('Annuleren en Esc laten het item staan en geven de focus terug aan de verwijderknop', async () => {
    await render(metItem())
    const verwijderKnop = knop(`${t('editor.verwijderen')}: ${naam}`)
    await toets(verwijderKnop, 'Enter')
    await toets(within(dialoog(), t('editor.annuleren')), 'Enter')
    await wacht()
    expect(dialoogWeg()).toBe(true)
    expect(document.activeElement).toBe(verwijderKnop)
    await toets(verwijderKnop, 'Enter')
    await act(async () => { dialoog().dispatchEvent(new Event('cancel', { cancelable: true })) })
    await wacht()
    expect(dialoogWeg()).toBe(true)
    expect(document.activeElement).toBe(verwijderKnop)
    expect(laatste.fasen[0]!.signalen).toHaveLength(1)
  })

  it('Verwijderen in de dialoog verwijdert het item, meldt het en zet de focus op Toevoegen', async () => {
    await render(metItem())
    await toets(knop(`${t('editor.verwijderen')}: ${naam}`), 'Enter')
    await toets(within(dialoog(), t('editor.verwijderen')), 'Enter')
    await wacht()
    expect(laatste.fasen[0]!.signalen).toHaveLength(0)
    expect(meldingen()).toContain(t('editor.itemVerwijderd', { n: 1 }))
    expect(dialoogWeg()).toBe(true)
    expect((document.activeElement as HTMLElement).textContent).toContain(t('editor.itemToevoegen', { lijst: t('editor.lijst.signalen') }))
  })

  it('een leeg item gaat zonder vraag weg', async () => {
    const plan = nieuwPlan()
    plan.fasen[0]!.signalen.push({ id: uuid(100), html: '' })
    await render(plan)
    await toets(knop(`${t('editor.verwijderen')}: ${naam}`), 'Enter')
    expect(laatste.fasen[0]!.signalen).toHaveLength(0)
  })
})

function within(el: HTMLElement, tekst: string) { return [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === tekst)! }

describe('fasen beheren (B-62, B-66)', () => {
  const wacht = () => act(async () => new Promise((r) => setTimeout(r, 5)))
  const faseTitel = (n: number, naam: string) => t('editor.faseTitel', { n, naam })
  const kaarten = () => [...host.querySelectorAll<HTMLElement>('.fase-kaart')]
  const dialoog = () => document.querySelector('dialog')
  const planMetFasen = (aantal: number) => {
    const plan = nieuwPlan()
    const tonen = ['groen', 'oranje', 'rood', 'blauw', 'paars', 'grijs'] as const
    plan.fasen = tonen.slice(0, aantal).map((toon, i) => ({ id: uuid(10 + i), naam: toon, toon, signalen: [], doen: [], nietDoen: [], triggers: [] }))
    return plan
  }

  it('Fase toevoegen geeft de eerste ongebruikte toon en haar naam, met de focus op de nieuwe fase', async () => {
    await render()
    await toets(knop(t('editor.faseToevoegen')), 'Enter')
    await wacht()
    expect(laatste.fasen).toHaveLength(4)
    expect(laatste.fasen[3]!.toon).toBe('blauw')
    expect(laatste.fasen[3]!.naam).toBe(toonNaam('blauw'))
    expect(document.activeElement?.id).toBe(`fase-${laatste.fasen[3]!.id}`)
    expect(meldingen()).toContain(t('editor.faseToegevoegd', { n: 4 }))
    expect(isValidPayloadV1(laatste)).toBe(true)
  })

  it('neemt de eerste vrije toon, ook als een toon vooraan vrijkwam', async () => {
    const plan = nieuwPlan()
    plan.fasen.splice(0, 1)
    await render(plan)
    await toets(knop(t('editor.faseToevoegen')), ' ')
    expect(laatste.fasen[2]!.toon).toBe('groen')
  })

  it('op de limiet van 6 is Fase toevoegen aria-disabled met uitleg, en doet een klik niets', async () => {
    await render(planMetFasen(6))
    const b = knop(t('editor.faseToevoegen'))
    expect(b.getAttribute('aria-disabled')).toBe('true')
    expect(host.textContent).toContain(t('editor.faseToevoegenVol'))
    expect(host.querySelector(`#${b.getAttribute('aria-describedby')}`)?.textContent).toBe(t('editor.faseToevoegenVol'))
    const vooraf = laatste
    await toets(b, 'Enter')
    expect(laatste).toBe(vooraf)
    expect(laatste.fasen).toHaveLength(6)
    expect(knop(t('editor.faseToevoegen')).getAttribute('aria-disabled')).toBe('true')
  })

  it('Omhoog en Omlaag verplaatsen een fase, houden de focus en melden de plaats met een vaste id', async () => {
    await render()
    const naam = (n: number) => faseTitel(n, ['groen', 'oranje', 'rood'][n - 1]!)
    await toets(knop(`${t('editor.omlaag')}: ${naam(1)}`), 'Enter')
    await wacht()
    expect(laatste.fasen.map((f) => f.toon)).toEqual(['oranje', 'groen', 'rood'])
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`${t('editor.omlaag')}: ${faseTitel(2, 'groen')}`)
    expect(meldingen()).toContain(t('editor.faseVerplaatst', { van: 1, naar: 2, totaal: 3 }))
    await toets(document.activeElement!, 'Enter')
    await wacht()
    expect(laatste.fasen.map((f) => f.toon)).toEqual(['oranje', 'rood', 'groen'])
    expect(document.querySelectorAll('.notices .notice')).toHaveLength(1)
    expect(meldingen()).toContain(t('editor.faseVerplaatst', { van: 2, naar: 3, totaal: 3 }))
    await toets(knop(`${t('editor.omhoog')}: ${faseTitel(3, 'groen')}`), ' ')
    await wacht()
    expect(laatste.fasen.map((f) => f.toon)).toEqual(['oranje', 'groen', 'rood'])
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`${t('editor.omhoog')}: ${faseTitel(2, 'groen')}`)
    expect(isValidPayloadV1(laatste)).toBe(true)
  })

  it('op de grens zijn Omhoog en Omlaag aria-disabled, blijven focusbaar en doen niets', async () => {
    await render()
    const eerste = knop(`${t('editor.omhoog')}: ${faseTitel(1, 'groen')}`)
    const laatsteKnop = knop(`${t('editor.omlaag')}: ${faseTitel(3, 'rood')}`)
    expect(eerste.getAttribute('aria-disabled')).toBe('true')
    expect(laatsteKnop.getAttribute('aria-disabled')).toBe('true')
    expect(eerste.disabled).toBe(false)
    const vooraf = laatste
    await toets(eerste, 'Enter')
    await toets(laatsteKnop, 'Enter')
    expect(laatste).toBe(vooraf)
    expect(document.activeElement).toBe(laatsteKnop)
  })

  it('Fase verwijderen vraagt een bevestiging met de focus op Annuleren; Annuleren laat het plan ongemoeid', async () => {
    await render()
    const verwijder = knop(`${t('editor.faseVerwijderen')}: ${faseTitel(2, 'oranje')}`)
    await toets(verwijder, 'Enter')
    expect(dialoog()).not.toBeNull()
    expect(dialoog()!.textContent).toContain(t('editor.faseVerwijderBevestiging'))
    expect(document.activeElement?.textContent).toBe(t('editor.annuleren'))
    expect(laatste.fasen).toHaveLength(3)
    await toets(document.activeElement!, 'Enter')
    await wacht()
    expect(dialoog()).toBeNull()
    expect(laatste.fasen).toHaveLength(3)
    expect(document.activeElement).toBe(verwijder)
  })

  it('bevestigen verwijdert de fase, meldt het en zet de focus op Fase toevoegen', async () => {
    await render()
    await toets(knop(`${t('editor.faseVerwijderen')}: ${faseTitel(2, 'oranje')}`), 'Enter')
    const bevestig = [...dialoog()!.querySelectorAll('button')].find((b) => b.textContent === t('editor.faseVerwijderen'))!
    await toets(bevestig, 'Enter')
    await wacht()
    expect(dialoog()).toBeNull()
    expect(laatste.fasen.map((f) => f.toon)).toEqual(['groen', 'rood'])
    expect(meldingen()).toContain(t('editor.faseVerwijderd', { n: 2 }))
    expect(document.activeElement).toBe(knop(t('editor.faseToevoegen')))
    expect(isValidPayloadV1(laatste)).toBe(true)
  })

  it('de laatste fase kan niet weg: aria-disabled met uitleg en geen dialoog', async () => {
    const plan = nieuwPlan()
    plan.fasen = [plan.fasen[0]!]
    await render(plan)
    const b = knop(`${t('editor.faseVerwijderen')}: ${faseTitel(1, 'groen')}`)
    expect(b.getAttribute('aria-disabled')).toBe('true')
    expect(host.querySelector(`#${b.getAttribute('aria-describedby')}`)?.textContent).toBe(t('editor.faseLaatste'))
    await toets(b, 'Enter')
    expect(dialoog()).toBeNull()
    expect(laatste.fasen).toHaveLength(1)
  })

  it('de toon wijzigen kan met een keuzelijst met label; gebruikte tonen zijn uitgeschakeld', async () => {
    await render()
    const keuze = [...host.querySelectorAll<HTMLSelectElement>('select')][0]!
    expect(([...host.querySelectorAll('label')].find((l) => l.control === keuze))?.textContent).toBe(t('editor.toonLabel'))
    expect([...keuze.options].map((o) => [o.value, o.disabled])).toEqual([
      ['groen', false], ['oranje', true], ['rood', true], ['blauw', false], ['paars', false], ['grijs', false],
    ])
    keuze.focus()
    await act(async () => {
      keuze.value = 'paars'
      keuze.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(laatste.fasen[0]!.toon).toBe('paars')
    expect(host.querySelector('.fase-kaart')!.classList.contains('fase-paars')).toBe(true)
    expect(isValidPayloadV1(laatste)).toBe(true)
  })

  it('een bestand met een dubbele toon opent, met uitleg bij beide fasen', async () => {
    const plan = nieuwPlan()
    plan.fasen[1]!.toon = 'groen'
    await render(plan)
    expect(host.textContent).toContain(t('editor.toonDubbel'))
    expect(host.querySelectorAll('.field-error').length).toBeGreaterThanOrEqual(2)
  })

  it('in alleen-lezen is alles voor fasen uitgeschakeld', async () => {
    await render(nieuwPlan(), true)
    const namen = [t('editor.faseToevoegen'), `${t('editor.omhoog')}: ${faseTitel(2, 'oranje')}`, `${t('editor.omlaag')}: ${faseTitel(2, 'oranje')}`, `${t('editor.faseVerwijderen')}: ${faseTitel(2, 'oranje')}`]
    for (const n of namen) expect(knop(n).disabled).toBe(true)
    for (const s of host.querySelectorAll('select')) expect(s.disabled).toBe(true)
    expect(laatste.fasen).toHaveLength(3)
  })

  it('elke fasekaart toont naam, pictogram en een kopband, los van kleur', async () => {
    await render(planMetFasen(6))
    expect(kaarten()).toHaveLength(6)
    for (const k of kaarten()) {
      expect(k.querySelector('svg.toon-icoon')?.getAttribute('aria-hidden')).toBe('true')
      expect(k.querySelector('.fase-band')).not.toBeNull()
      expect(k.querySelector('.fase-toonnaam')?.textContent).toMatch(/\S/)
    }
  })
})

// Direct van schijf: Vitest maakt geïmporteerde CSS buiten app.css leeg.
const tokens = readFileSync(join(import.meta.dirname, '../../../../packages/ui/src/tokens.css'), 'utf8')

describe('tonen zijn ook zonder kleur te onderscheiden (spec §7.1, WCAG 1.4.1)', () => {
  const kleuren: Record<string, string> = { groen: '1E7B34', oranje: 'B54708', rood: 'B42318', blauw: '1A3FA8', paars: '6941C6', grijs: '475467' }
  it('elke toon heeft een eigen naam en vorm, een kleur uit §7.2, een randstijl en een patroon in het stylesheet', () => {
    const namen = new Set<string>()
    const vormen = new Set<string>()
    const patronen = new Set<string>()
    for (const toon of TONEN) {
      const naam = toonNaam(toon)
      const vorm = toonVorm(toon)
      expect(naam).toMatch(/\S/)
      expect(vorm).toMatch(/\S/)
      namen.add(naam)
      vormen.add(vorm)
      const regel = css.match(new RegExp(`\\.fase-${toon} \\{([^}]*)\\}`))?.[1] ?? ''
      // De kleur komt uit het token (packages/ui tokens.css), met de waarde van §7.2.
      expect(regel).toContain(`--fase-kleur: var(--fase-${toon})`)
      expect(tokens).toContain(`--fase-${toon}: #${kleuren[toon]};`)
      expect(regel).toMatch(/--fase-randstijl: [^;]+;/)
      patronen.add(`${regel.match(/--fase-randstijl: ([^;]+);/)?.[1]}|${regel.match(/--fase-patroon: ([^;]+);/)?.[1]}`)
      expect(TOON_VORM[toon]).toBeDefined()
    }
    expect(namen.size).toBe(6)
    expect(vormen.size).toBe(6)
    // Randstijl plus patroon is voor elke toon anders: ook in grijswaarden te onderscheiden.
    expect(patronen.size).toBe(6)
  })

  it('het stylesheet gebruikt geen inline stijl en geen externe adressen voor de fasen (CSP)', () => {
    const fasenCss = css.slice(css.indexOf('Fasen herkenbaar'))
    expect(fasenCss).not.toMatch(/url\(|@import|https?:/)
    const src = import.meta.glob('./*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    for (const [pad, tekst] of Object.entries(src)) if (!pad.endsWith('.test.tsx')) expect(tekst, pad).not.toMatch(/style=\{/)
  })
})

/*
 * #178: de editor geeft bij elke wijziging mee wat er gebeurde (de vaste zin in de geschiedenis,
 * spec §5.1), en een open itemeditor volgt een plan dat van buitenaf terugging (ongedaan maken).
 */
describe('wijzigingen voor geschiedenis en ongedaan maken (#178)', () => {
  const zetter: { zet: (p: SignaleringsplanPayload) => void } = { zet: () => {} }
  let wijzigingen: { soort: string; key?: string }[] = []

  function Extern({ start }: { start: SignaleringsplanPayload }) {
    const [plan, setPlan] = useState(start)
    useEffect(() => {
      zetter.zet = setPlan
    }, [])
    return (
      <NoticeProvider regionLabel="Meldingen">
        <NoticeSlot />
        <PlanEditor
          plan={plan}
          readOnly={false}
          onChange={(p, change) => {
            laatste = p
            wijzigingen.push(change)
            setPlan(p)
          }}
          vandaag="2026-12-18"
        />
      </NoticeProvider>
    )
  }

  async function renderExtern() {
    wijzigingen = []
    laatste = nieuwPlan()
    root = createRoot(host)
    await act(async () => root!.render(<Extern start={laatste} />))
  }

  it('geeft de soort mee: kop, fase toevoegen, item en contactpersoon', async () => {
    await renderExtern()
    await typ(veld(t('editor.voornaam')), 'Sam')
    expect(wijzigingen.at(-1)).toEqual({ soort: 'bewerkt', key: 'kop.voornaam' })
    await toets(knop(t('editor.faseToevoegen')), 'Enter')
    expect(wijzigingen.at(-1)).toEqual({ soort: 'faseToegevoegd' })
    await voegItemToe(lijstEls()[0]!, 'Tekst')
    expect(wijzigingen.some((w) => w.soort === 'bewerkt' && w.key?.startsWith('item.'))).toBe(true)
    await toets(knop(t('contacten.toevoegen')), 'Enter')
    expect(wijzigingen.at(-1)).toEqual({ soort: 'contact' })
  })

  it('een open itemeditor toont het teruggezette item, en de volgende toets draait het niet terug', async () => {
    await renderExtern()
    await toets(lijstKnop(lijstEls()[0]!, t('editor.itemToevoegen', { lijst: t('editor.lijst.signalen') })), 'Enter')
    await inEditor((e) => e.commands.insertContent('eerste'))
    const naEerste = laatste
    await inEditor((e) => e.commands.insertContent(' tweede'))
    expect(laatste.fasen[0]!.signalen[0]!.html).toBe('<p>eerste tweede</p>')
    // Ongedaan maken van buitenaf (de knop van de app): het plan gaat terug, de editor blijft open.
    await act(async () => zetter.zet(naEerste))
    expect(editorEl().textContent).toBe('eerste')
    await inEditor((e) => e.commands.insertContent('!'))
    expect(laatste.fasen[0]!.signalen[0]!.html).not.toContain('tweede')
    expect(laatste.fasen[0]!.signalen[0]!.html).toContain('eerste')
  })
})

describe('matrix: slepen en verplaatsen (#222, B-70)', () => {
  const wacht = () => act(async () => new Promise((r) => setTimeout(r, 5)))
  const naam = (n: number, lijst = 'signalen') => t('editor.itemNaam', { lijst: t(`editor.lijst.${lijst}`), n })
  const metItems = () => {
    const plan = nieuwPlan()
    for (let i = 0; i < 3; i++) plan.fasen[0]!.signalen.push({ id: uuid(100 + i), html: `<p>Item ${i}</p>` })
    plan.fasen[1]!.doen.push({ id: uuid(200), html: '<p>Doen</p>' })
    return plan
  }
  const handvat = (n: number, lijst = 'signalen') => knop(`${t('editor.verplaatsen')}: ${naam(n, lijst)}`)

  /** Een pointer-gebeurtenis zoals browsers die sturen; jsdom heeft geen PointerEvent. */
  const pointer = (el: Element, type: string, x: number, y: number, pointerType = 'mouse') =>
    act(async () => {
      const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })
      Object.defineProperties(e, { pointerId: { value: 1 }, pointerType: { value: pointerType } })
      el.dispatchEvent(e)
    })

  /** jsdom kent geen layout: elk item is 50 hoog, elke fase 100, en `elementsFromPoint` geeft een cel. */
  function layout(celOp: () => Element | null) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const rij = (this as HTMLElement).dataset?.faseRij
      const item = (this as HTMLElement).dataset?.itemId
      const i = rij !== undefined ? [...document.querySelectorAll('[data-fase-rij]')].indexOf(this) : item !== undefined ? [...this.parentElement!.children].indexOf(this) : 0
      const hoogte = rij !== undefined ? 100 : 50
      return { top: i * hoogte, height: hoogte, bottom: (i + 1) * hoogte, left: 0, right: 100, width: 100, x: 0, y: i * hoogte, toJSON: () => ({}) }
    })
    ;(document as unknown as { elementsFromPoint: () => Element[] }).elementsFromPoint = () => {
      const cel = celOp()
      return cel ? [cel] : []
    }
  }
  afterEach(() => {
    delete (document as unknown as { elementsFromPoint?: unknown }).elementsFromPoint
  })
  const cel = (fase: number, lijst: string) => host.querySelectorAll<HTMLElement>('[data-cel]')[fase * 4 + LIJSTEN.indexOf(lijst as 'signalen')]!

  it('toont fasen als rijen en lijsten als kolommen: kolomkoppen en een cel per fase en lijst', async () => {
    await render(metItems())
    expect([...host.querySelectorAll('.matrix-kop span')].map((s) => s.textContent).filter(Boolean)).toEqual([...LIJSTEN.map((l) => t(`editor.lijst.${l}`)), t('editor.bellen')])
    expect(host.querySelectorAll('[data-fase-rij]')).toHaveLength(3)
    expect(host.querySelectorAll('[data-cel]')).toHaveLength(12)
  })

  it('met het toetsenbord: Verplaatsen opent een menu met elke andere cel; kiezen verhuist het item, meldt het en houdt de focus erop', async () => {
    await render(metItems())
    await toets(handvat(2), 'Enter')
    expect(handvat(2).getAttribute('aria-expanded')).toBe('true')
    const groep = host.querySelector('.verplaats-menu')!
    // 3 fasen x 4 lijsten, min de eigen cel.
    expect(groep.querySelectorAll('button')).toHaveLength(11)
    const doel = `${t('editor.faseTitel', { n: 2, naam: 'oranje' })}, ${t('editor.lijst.doen')}`
    await toets(knop(t('editor.verplaatsDoel', { doel })), 'Enter')
    await wacht()
    expect(laatste.fasen[0]!.signalen.map((i) => i.id)).toEqual([uuid(100), uuid(102)])
    expect(laatste.fasen[1]!.doen.map((i) => i.id)).toEqual([uuid(200), uuid(101)])
    expect(meldingen()).toContain(t('editor.itemGeland', { fase: t('editor.faseTitel', { n: 2, naam: 'oranje' }), lijst: t('editor.lijst.doen'), naar: 2, totaal: 2 }))
    expect(document.activeElement?.id).toBe(`item-${uuid(101)}`)
    expect(isValidPayloadV1(laatste)).toBe(true)
  })

  it('naar een ingeklapte fase: de focus gaat naar de kop van die fase, niet naar <body>', async () => {
    await render(metItems())
    await toets(knop(`${t('editor.faseInklappen')}: ${t('editor.faseTitel', { n: 2, naam: 'oranje' })}`), 'Enter')
    await toets(handvat(2), 'Enter')
    const doel = `${t('editor.faseTitel', { n: 2, naam: 'oranje' })}, ${t('editor.lijst.doen')}`
    await toets(knop(t('editor.verplaatsDoel', { doel })), 'Enter')
    await wacht()
    expect(laatste.fasen[1]!.doen.map((i) => i.id)).toContain(uuid(101))
    expect(document.activeElement).toBe(host.querySelector(`#fase-${laatste.fasen[1]!.id}`))
  })

  it('een volle doellijst weigert met een melding en laat het plan staan', async () => {
    const plan = metItems()
    for (let i = 0; i < 20; i++) plan.fasen[1]!.doen.push({ id: uuid(300 + i), html: '<p>x</p>' })
    plan.fasen[1]!.doen.length = 20
    await render(plan)
    await toets(handvat(1), 'Enter')
    const doel = `${t('editor.faseTitel', { n: 2, naam: 'oranje' })}, ${t('editor.lijst.doen')}`
    const k = knop(t('editor.verplaatsDoelVol', { doel }))
    expect(k.getAttribute('aria-disabled')).toBe('true')
    await toets(k, 'Enter')
    expect(meldingen()).toContain(t('editor.sleepVol', { lijst: t('editor.lijst.doen') }))
    expect(laatste.fasen[0]!.signalen).toHaveLength(3)
  })

  it.each(['mouse', 'pen', 'touch'])('slepen met %s: een streep toont waar het item landt, loslaten verhuist het', async (soort) => {
    await render(metItems())
    // Het doel is de cel "Wat helpt" van fase 2, onder het bestaande item (y = 80 > midden 25).
    layout(() => cel(1, 'doen'))
    const h = handvat(1)
    await pointer(h, 'pointerdown', 10, 10, soort)
    await pointer(h, 'pointermove', 12, 11, soort)
    expect(host.querySelector('.drop-plek')).toBeNull()
    await pointer(h, 'pointermove', 200, 80, soort)
    expect(host.querySelectorAll('.drop-plek')).toHaveLength(1)
    expect(cel(1, 'doen').classList.contains('cel-doel')).toBe(true)
    expect(host.querySelector('.drop-plek')!.getAttribute('aria-hidden')).toBe('true')
    await pointer(h, 'pointerup', 200, 80, soort)
    expect(host.querySelector('.drop-plek')).toBeNull()
    expect(laatste.fasen[0]!.signalen.map((i) => i.id)).toEqual([uuid(101), uuid(102)])
    expect(laatste.fasen[1]!.doen.map((i) => i.id)).toEqual([uuid(200), uuid(100)])
    expect(isValidPayloadV1(laatste)).toBe(true)
  })

  it('een tik zonder te bewegen opent het menu en sleept niet; Escape breekt een sleep af', async () => {
    await render(metItems())
    layout(() => cel(1, 'doen'))
    const h = handvat(1)
    await pointer(h, 'pointerdown', 10, 10)
    await pointer(h, 'pointerup', 10, 10)
    expect(laatste.fasen[0]!.signalen).toHaveLength(3)
    await pointer(h, 'pointerdown', 10, 10)
    await pointer(h, 'pointermove', 200, 80)
    expect(host.querySelector('.drop-plek')).not.toBeNull()
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(host.querySelector('.drop-plek')).toBeNull()
    await pointer(h, 'pointerup', 200, 80)
    expect(laatste.fasen[0]!.signalen).toHaveLength(3)
  })

  it('de klik na een sleep opent het menu niet, ook niet als er tijd verstrijkt; de volgende tik wel', async () => {
    vi.useFakeTimers()
    try {
      await render(metItems())
      layout(() => cel(1, 'doen'))
      const h = handvat(1)
      await pointer(h, 'pointerdown', 10, 10)
      await pointer(h, 'pointermove', 200, 80)
      await pointer(h, 'pointerup', 200, 80)
      await act(async () => void vi.advanceTimersByTime(50))
      await act(async () => void h.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
      expect(handvat(1).getAttribute('aria-expanded')).toBe('false')
      const h2 = handvat(1)
      await pointer(h2, 'pointerdown', 10, 10)
      await pointer(h2, 'pointerup', 10, 10)
      await act(async () => void h2.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
      expect(handvat(1).getAttribute('aria-expanded')).toBe('true')
    } finally {
      vi.useRealTimers()
    }
  })

  it('een klik op itemtekst opent de editor niet als er tekst geselecteerd is', async () => {
    await render(metItems())
    const sel = vi.spyOn(globalThis, 'getSelection').mockReturnValue({ toString: () => 'woord' } as unknown as Selection)
    await act(async () => host.querySelector<HTMLElement>('.item-tikbaar')!.click())
    expect(host.querySelector('.ProseMirror')).toBeNull()
    sel.mockReturnValue({ toString: () => '' } as unknown as Selection)
    await act(async () => host.querySelector<HTMLElement>('.item-tikbaar')!.click())
    expect(host.querySelector('.ProseMirror')).not.toBeNull()
    sel.mockRestore()
  })

  it('autoscroll: scrolt omhoog of omlaag bij de rand, niet in het midden; bij minder beweging een vaste stap', () => {
    expect(autoscrollStap(400, 0, 800, false)).toBe(0)
    expect(autoscrollStap(2, 0, 800, false)).toBeLessThan(0)
    expect(autoscrollStap(798, 0, 800, false)).toBeGreaterThan(0)
    expect(autoscrollStap(0, 0, 800, false)).toBe(-AUTOSCROLL_MAX)
    expect(autoscrollStap(5, 0, 800, true)).toBe(-AUTOSCROLL_STAP_VAST)
    expect(autoscrollStap(795, 0, 800, true)).toBe(AUTOSCROLL_STAP_VAST)
    expect(autoscrollStap(400, 0, 800, true)).toBe(0)
  })

  it('loslaten buiten een cel verandert niets; in alleen-lezen is slepen uit', async () => {
    await render(metItems())
    layout(() => null)
    const h = handvat(1)
    await pointer(h, 'pointerdown', 10, 10)
    await pointer(h, 'pointermove', 200, 80)
    expect(host.querySelector('.drop-plek')).toBeNull()
    await pointer(h, 'pointerup', 200, 80)
    expect(laatste.fasen[0]!.signalen).toHaveLength(3)
  })

  it('een fase slepen herordent de rijen en meldt de plaats', async () => {
    await render(metItems())
    layout(() => null)
    const greep = host.querySelectorAll('.sleep-handvat-fase')[2]!
    await pointer(greep, 'pointerdown', 5, 250)
    await pointer(greep, 'pointermove', 5, 20)
    expect(host.querySelector('.fase-drop-boven')).not.toBeNull()
    await pointer(greep, 'pointerup', 5, 20)
    expect(laatste.fasen.map((f) => f.toon)).toEqual(['rood', 'groen', 'oranje'])
    expect(meldingen()).toContain(t('editor.faseVerplaatst', { van: 3, naar: 1, totaal: 3 }))
  })

  it('de greep van een fase is voor de aanwijzer; voor het toetsenbord blijven Omhoog en Omlaag', async () => {
    await render(metItems())
    for (const greep of host.querySelectorAll('.sleep-handvat-fase')) expect(greep.getAttribute('aria-hidden')).toBe('true')
    expect(knop(`${t('editor.omhoog')}: ${t('editor.faseTitel', { n: 2, naam: 'oranje' })}`)).toBeTruthy()
  })

  it('een fase klapt in en uit; het paneel volgt aria-expanded', async () => {
    await render(metItems())
    const titel = t('editor.faseTitel', { n: 1, naam: 'groen' })
    const k = knop(`${t('editor.faseInklappen')}: ${titel}`)
    expect(k.getAttribute('aria-expanded')).toBe('true')
    await toets(k, 'Enter')
    expect(k.getAttribute('aria-expanded')).toBe('false')
    expect(document.getElementById(k.getAttribute('aria-controls')!)!.hidden).toBe(true)
    expect(k.getAttribute('aria-label')).toBe(`${t('editor.faseUitklappen')}: ${titel}`)
  })

  it('"Wie bellen" toont de contactpersonen van de fase als tekst', async () => {
    const plan = metItems()
    plan.contacten.push({ id: uuid(400), rol: '<b>Dienst</b>', naam: 'An', telefoon: '0470 12 34 56', faseIds: [uuid(10)] })
    await render(plan)
    const bellen = host.querySelectorAll('.editor-bellen')
    expect(bellen[0]!.textContent).toContain('<b>Dienst</b>')
    expect(bellen[0]!.querySelector('b')).toBeNull()
    expect(bellen[1]!.textContent).toContain(t('editor.bellenLeeg'))
  })

  it('een klik op de tekst van een item opent de editor in de cel', async () => {
    await render(metItems())
    await act(async () => host.querySelector<HTMLElement>('.item-tikbaar')!.click())
    expect(host.querySelector('.ProseMirror')).not.toBeNull()
  })

  it('het stylesheet: tikdoelen van 44 px voor greep en menu, geen horizontale scroll door vaste breedtes', () => {
    expect(css).toMatch(/\.sleep-handvat-fase \{[^}]*min-height: 44px/)
    expect(css).toMatch(/\.menu-knop \{[^}]*min-height: 44px/)
    expect(css).toMatch(/\.sleep-handvat \{[^}]*touch-action: none/)
    // De kaartweergave is de basis; de matrix komt pas vanaf 960 px.
    expect(css).toMatch(/@media \(min-width: 960px\)/)
  })
})
