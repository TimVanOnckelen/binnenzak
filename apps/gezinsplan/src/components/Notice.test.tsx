import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { NoticeProvider } from './Notice'
import { useNotice, type NoticeApi } from './useNotice'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

function Grab({ onApi }: { onApi: (api: NoticeApi) => void }) {
  const api = useNotice()
  useEffect(() => { onApi(api) }, [onApi, api])
  return null
}

function mount(): NoticeApi {
  let api: NoticeApi | undefined
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<NoticeProvider><Grab onApi={(a) => { api = a }} /></NoticeProvider>))
  return api!
}

const notices = () => [...host!.querySelectorAll('.notice')] as HTMLElement[]
const key = (el: Element, k: string) =>
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })) })

describe('Notice', () => {
  it('zet meldingen in live regions die al vóór de melding in de DOM stonden', () => {
    const api = mount()
    // Leeg, maar aanwezig: anders lezen schermlezers de eerste melding niet betrouwbaar voor.
    const polite = host!.querySelector('[aria-live="polite"]')!
    const assertive = host!.querySelector('[aria-live="assertive"]')!
    expect(polite.getAttribute('role')).toBe('status')
    expect(assertive.getAttribute('role')).toBe('alert')
    expect(polite.children).toHaveLength(0)
    act(() => {
      api.notify({ tone: 'info', text: 'Info' })
      api.notify({ tone: 'warning', text: 'Let op' })
      api.notify({ tone: 'error', text: 'Mislukt' })
    })
    // Dezelfde elementen als voordien, nu gevuld.
    expect(host!.querySelector('[aria-live="polite"]')).toBe(polite)
    expect(host!.querySelector('[aria-live="assertive"]')).toBe(assertive)
    expect([...polite.querySelectorAll('.notice')].map((n) => n.textContent)).toEqual([
      expect.stringContaining('Info'),
      expect.stringContaining('Let op'),
    ])
    expect(assertive.querySelector('.notice')!.textContent).toContain('Mislukt')
    // Geen eigen role per melding: dat zou dubbel voorlezen.
    expect(notices().every((n) => !n.hasAttribute('role'))).toBe(true)
  })

  it('staat vóór de app in de focusvolgorde en niet als zwevende laag', () => {
    const api = mount()
    act(() => api.notify({ tone: 'warning', text: 'Groot plan' }))
    const region = host!.querySelector('.notices')!
    const main = host!.querySelector('.notice-main')!
    expect(region.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(region.getAttribute('aria-label')).toBe('Meldingen')
  })

  it('vervangt een melding met hetzelfde id in plaats van ze te stapelen', () => {
    const api = mount()
    act(() => api.notify({ id: 'grootte', tone: 'warning', text: 'Bijna vol' }))
    act(() => api.notify({ id: 'grootte', tone: 'error', text: 'Vol' }))
    expect(notices()).toHaveLength(1)
    expect(notices()[0].textContent).toContain('Vol')
    expect(notices()[0].closest('[aria-live]')!.getAttribute('aria-live')).toBe('assertive')
  })

  it('sluit via dismiss(id)', () => {
    const api = mount()
    act(() => api.notify({ id: 'x', tone: 'info', text: 'Weg' }))
    act(() => api.dismiss('x'))
    expect(notices()).toHaveLength(0)
  })

  it('heeft een echte sluitknop met een toegankelijke naam (Enter en Spatie werken native)', () => {
    const api = mount()
    act(() => api.notify({ tone: 'info', text: 'Hallo' }))
    const btn = notices()[0].querySelector('button')!
    expect(btn.getAttribute('type')).toBe('button')
    expect(btn.getAttribute('aria-label')).toBe('Melding sluiten')
    act(() => btn.click())
    expect(notices()).toHaveLength(0)
  })

  it('sluit met Escape op de sluitknop', () => {
    const api = mount()
    act(() => api.notify({ tone: 'error', text: 'Fout' }))
    key(notices()[0].querySelector('button')!, 'Escape')
    expect(notices()).toHaveLength(0)
  })

  it('zet na sluiten met het toetsenbord de focus op de volgende melding', async () => {
    const api = mount()
    act(() => {
      api.notify({ tone: 'warning', text: 'Een' })
      api.notify({ tone: 'warning', text: 'Twee' })
    })
    const first = notices()[0].querySelector('button')!
    first.focus()
    key(first, 'Escape')
    await act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))))
    expect(notices()).toHaveLength(1)
    expect(document.activeElement).toBe(notices()[0].querySelector('button'))
  })

  const nextFrame = () => act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))))

  function outsideButton(label = 'Ergens in het plan'): HTMLButtonElement {
    const btn = document.createElement('button')
    btn.textContent = label
    host!.querySelector('.notice-main')!.append(btn)
    return btn
  }

  it('zet na sluiten van de laatste melding de focus terug waar de gebruiker vandaan kwam', async () => {
    const api = mount()
    const origin = outsideButton()
    origin.focus()
    act(() => api.notify({ tone: 'warning', text: 'Enige' }))
    const close = notices()[0].querySelector('button')!
    close.focus()
    key(close, 'Escape')
    await nextFrame()
    expect(notices()).toHaveLength(0)
    expect(document.activeElement).toBe(origin)
  })

  it('valt terug op de hoofdinhoud als het vorige element niet meer bestaat, nooit op <body>', async () => {
    const api = mount()
    const origin = outsideButton()
    origin.focus()
    act(() => api.notify({ tone: 'info', text: 'Enige' }))
    const close = notices()[0].querySelector('button')!
    close.focus()
    origin.remove()
    act(() => close.click())
    await nextFrame()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(host!.querySelector('.notice-main'))
  })

  it('zet de focus op de melding als de oproeper daarom vraagt, en daarna terug', async () => {
    const api = mount()
    const origin = outsideButton('Afbeelding invoegen')
    origin.focus()
    act(() => api.notify({ tone: 'error', text: 'Te groot', focus: true }))
    await nextFrame()
    const close = notices()[0].querySelector('button')!
    expect(document.activeElement).toBe(close)
    key(close, 'Escape')
    await nextFrame()
    expect(document.activeElement).toBe(origin)
  })

  it('steelt de focus niet zonder vraag (bv. een fout bij automatisch bewaren tijdens het typen)', async () => {
    const api = mount()
    const origin = outsideButton()
    origin.focus()
    act(() => api.notify({ tone: 'error', text: 'Bewaren mislukt' }))
    await nextFrame()
    expect(document.activeElement).toBe(origin)
  })

  it('springt met Alt+Shift+M naar de nieuwste melding, vanaf eender waar', async () => {
    const api = mount()
    const origin = outsideButton()
    origin.focus()
    act(() => {
      api.notify({ tone: 'info', text: 'Oud' })
      api.notify({ tone: 'warning', text: 'Nieuw' })
    })
    act(() => { origin.dispatchEvent(new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', altKey: true, shiftKey: true, bubbles: true })) })
    const newest = notices().find((n) => n.textContent!.includes('Nieuw'))!
    expect(document.activeElement).toBe(newest.querySelector('button'))
    // Na het sluiten van alle meldingen terug naar het vertrekpunt.
    key(document.activeElement!, 'Escape')
    await nextFrame()
    key(document.activeElement!, 'Escape')
    await nextFrame()
    expect(notices()).toHaveLength(0)
    expect(document.activeElement).toBe(origin)
  })

  it('doet niets met Alt+Shift+M als er geen melding is', () => {
    mount()
    const origin = outsideButton()
    origin.focus()
    const ev = new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', altKey: true, shiftKey: true, bubbles: true, cancelable: true })
    act(() => { origin.dispatchEvent(ev) })
    expect(document.activeElement).toBe(origin)
    expect(ev.defaultPrevented).toBe(false)
  })

  it('verdwijnt niet vanzelf: een melding over verwijderde inhoud mag niet onopgemerkt blijven', async () => {
    const api = mount()
    act(() => api.notify({ tone: 'warning', text: 'Blijft' }))
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(notices()).toHaveLength(1)
  })

  it('toont hoogstens enkele meldingen tegelijk', () => {
    const api = mount()
    act(() => {
      for (let i = 0; i < 10; i++) api.notify({ tone: 'info', text: `m${i}` })
    })
    expect(notices().length).toBeLessThanOrEqual(3)
    expect(notices().at(-1)!.textContent).toContain('m9')
  })

  it('weigert te werken buiten een NoticeProvider', () => {
    const Bad = () => {
      useNotice()
      return null
    }
    host = document.createElement('div')
    root = createRoot(host)
    const orig = console.error
    console.error = () => {}
    try {
      expect(() => act(() => root!.render(<Bad />))).toThrow()
    } finally {
      console.error = orig
    }
  })

  it('een actieknop (#11): bedienbaar met het toetsenbord, vóór de sluitknop, en sluit de melding niet zelf', () => {
    const api = mount()
    const onSelect = vi.fn()
    act(() => api.notify({ id: 'x', tone: 'error', text: 'Conflict', action: { label: 'Bewaar als nieuw bestand', onSelect } }))
    const buttons = [...notices()[0].querySelectorAll('button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['Bewaar als nieuw bestand', '×'])
    expect(buttons[0].getAttribute('type')).toBe('button')
    act(() => buttons[0].click())
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(notices()).toHaveLength(1)
  })

  it('meerdere actieknoppen (#11): in volgorde, vóór de sluitknop', () => {
    const api = mount()
    const save = vi.fn()
    const remove = vi.fn()
    act(() => api.notify({ id: 'x', tone: 'warning', text: 'Kopie', action: { label: 'Bewaren', onSelect: save }, actions: [{ label: 'Verwijderen', onSelect: remove }] }))
    const buttons = [...notices()[0].querySelectorAll('button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['Bewaren', 'Verwijderen', '×'])
    act(() => buttons[1].click())
    expect(remove).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
  })

  it('close(id) na een actie: de focus gaat terug waar de gebruiker vandaan kwam, niet naar <body> (WCAG 2.4.3)', async () => {
    const api = mount()
    const origin = outsideButton()
    origin.focus()
    act(() => api.notify({ id: 'kopie', tone: 'warning', text: 'Kopie', action: { label: 'Bewaren', onSelect: () => {} } }))
    const action = notices()[0].querySelector('button')!
    action.focus()
    act(() => api.close('kopie'))
    await nextFrame()
    expect(notices()).toHaveLength(0)
    expect(document.activeElement).toBe(origin)
  })

  it('close(id) zet de focus op de volgende melding als die er is', async () => {
    const api = mount()
    act(() => {
      api.notify({ id: 'a', tone: 'warning', text: 'Een', action: { label: 'Doe', onSelect: () => {} } })
      api.notify({ id: 'b', tone: 'warning', text: 'Twee' })
    })
    notices()[0].querySelector('button')!.focus()
    act(() => api.close('a'))
    await nextFrame()
    expect(document.activeElement).toBe(notices()[0].querySelector('button'))
  })

  it('close(id) steelt de focus niet als die niet in de meldingen stond', async () => {
    const api = mount()
    const origin = outsideButton()
    origin.focus()
    act(() => api.notify({ id: 'x', tone: 'info', text: 'Weg' }))
    const elsewhere = outsideButton('Elders')
    elsewhere.focus()
    act(() => api.close('x'))
    await nextFrame()
    expect(document.activeElement).toBe(elsewhere)
  })

  it('een nieuwe tekst voor dezelfde melding laat de focus op de knop staan (zelfde plek, zelfde element)', () => {
    const api = mount()
    act(() => {
      api.notify({ id: 'kopie', tone: 'warning', text: 'Kopie', action: { label: 'Bewaren', onSelect: () => {} } })
      api.notify({ id: 'ander', tone: 'warning', text: 'Ander' })
    })
    const action = notices()[0].querySelector('button')!
    action.focus()
    act(() => api.notify({ id: 'kopie', tone: 'warning', text: 'Kopie bewaard', action: { label: 'Bewaren', onSelect: () => {} } }))
    expect(notices().map((n) => n.textContent)).toEqual([expect.stringContaining('Kopie bewaard'), expect.stringContaining('Ander')])
    expect(document.activeElement).toBe(action)
  })
})
