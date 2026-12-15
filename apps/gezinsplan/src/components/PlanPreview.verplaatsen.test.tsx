import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { FamilyPlan } from '../types'
import { PlanPreview } from './PlanPreview'
import nlBE from '../i18n/nl-BE.json'
import css from '../app.css?raw'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})

let root: Root | undefined
let host: HTMLElement
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

const plan = (extra: { x?: number; y?: number } = {}): FamilyPlan => ({
  id: 'p',
  familyMember: { id: 'm', name: 'Sam' },
  aspects: [{ id: 'a', title: 'School', color: '#FF6B6B', details: [], ...extra }],
  createdAt: new Date(0),
  updatedAt: new Date(0),
})

function mount(props: Partial<React.ComponentProps<typeof PlanPreview>> = {}) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  const onMove = vi.fn()
  const onArrange = vi.fn()
  act(() => root!.render(<PlanPreview plan={plan()} pageSize="A4" orientation="landscape" onMove={onMove} onArrange={onArrange} {...props} />))
  return { onMove, onArrange }
}

const card = () => host.querySelector<HTMLElement>('[data-card="a"]')!
const status = () => host.querySelector('[role="status"]')!.textContent

function pointer(el: Element, type: string, x: number, y: number, init: Record<string, unknown> = {}) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })
  Object.defineProperties(e, {
    pointerId: { value: init.pointerId ?? 1 },
    isPrimary: { value: init.isPrimary ?? true },
    pointerType: { value: init.pointerType ?? 'mouse' },
  })
  act(() => void el.dispatchEvent(e))
}
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
  act(() => void el.dispatchEvent(e))
  return e
}

describe('bubbles slepen', () => {
  it('verplaatst de kaart met de muis, en meldt dat pas bij loslaten één keer aan de store', () => {
    const { onMove } = mount()
    pointer(card(), 'pointerdown', 100, 100)
    pointer(card(), 'pointermove', 102, 100) // onder de drempel: nog geen sleepbeweging
    expect(card().className).not.toContain('pv-dragging')
    pointer(card(), 'pointermove', 160, 130)
    expect(card().className).toContain('pv-dragging')
    expect(onMove).not.toHaveBeenCalled() // tijdens het slepen niets in de store
    pointer(card(), 'pointerup', 160, 130)
    expect(onMove).toHaveBeenCalledTimes(1)
    const [id, x, y, opts] = onMove.mock.calls[0]
    expect(id).toBe('a')
    expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true)
    expect(opts).toBeUndefined() // geen samenvoegsleutel: één sleepbeweging = één undo-stap
    expect(status()).toContain('School verplaatst')
  })

  it('Escape tijdens het slepen zet de kaart terug, zonder update', () => {
    const { onMove } = mount()
    pointer(card(), 'pointerdown', 100, 100)
    pointer(card(), 'pointermove', 200, 100)
    expect(card().className).toContain('pv-dragging')
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => void document.body.dispatchEvent(e))
    expect(e.defaultPrevented).toBe(true)
    expect(card().className).not.toContain('pv-dragging')
    pointer(card(), 'pointerup', 200, 100)
    expect(onMove).not.toHaveBeenCalled()
    expect(status()).toContain('staat weer op zijn plaats')
  })

  it('een tweede vinger breekt het slepen af', () => {
    const { onMove } = mount()
    pointer(card(), 'pointerdown', 100, 100)
    pointer(card(), 'pointermove', 200, 100)
    pointer(host.querySelector('.pv-viewport')!, 'pointerdown', 50, 50, { pointerId: 2, isPrimary: false, pointerType: 'touch' })
    expect(card().className).not.toContain('pv-dragging')
    pointer(card(), 'pointerup', 200, 100)
    expect(onMove).not.toHaveBeenCalled()
  })

  it('een klik zonder beweging verplaatst niets', () => {
    const { onMove } = mount()
    pointer(card(), 'pointerdown', 100, 100)
    pointer(card(), 'pointerup', 100, 100)
    expect(onMove).not.toHaveBeenCalled()
  })

  it('op touch sleept alleen de greep, een vinger elders op de kaart scrolt', () => {
    const { onMove } = mount()
    pointer(card(), 'pointerdown', 100, 100, { pointerType: 'touch' })
    pointer(card(), 'pointermove', 200, 100, { pointerType: 'touch' })
    expect(card().className).not.toContain('pv-dragging')
    const grip = host.querySelector('.pv-grip')!
    pointer(grip, 'pointerdown', 100, 100, { pointerType: 'touch' })
    pointer(card(), 'pointermove', 200, 100, { pointerType: 'touch' })
    expect(card().className).toContain('pv-dragging')
    pointer(card(), 'pointerup', 200, 100, { pointerType: 'touch' })
    expect(onMove).toHaveBeenCalledTimes(1)
  })

  it('in een alleen-lezen plan start er geen sleepbeweging, en is er geen grip, menu of schikknop', () => {
    const { onMove } = mount({ readOnly: true, plan: plan({ x: 10, y: 10 }) })
    pointer(card(), 'pointerdown', 100, 100)
    pointer(card(), 'pointermove', 200, 100)
    pointer(card(), 'pointerup', 200, 100)
    expect(card().className).not.toContain('pv-dragging')
    expect(onMove).not.toHaveBeenCalled()
    expect(host.querySelector('.pv-grip, .pv-menubtn')).toBeNull()
    expect(host.querySelector('.pv-bar')).toBeNull()
    const e = key(card(), 'ArrowRight')
    expect(e.defaultPrevented).toBe(false) // de pagina scrolt zoals gewoonlijk
    expect(onMove).not.toHaveBeenCalled()
  })
})

describe('bubbles verplaatsen zonder slepen', () => {
  it('pijltjes verplaatsen met 10, Shift met 50, samengevoegd (coalesce) en zonder dat de pagina scrolt', () => {
    const { onMove } = mount({ plan: plan({ x: 100, y: 100 }) })
    const e = key(card(), 'ArrowRight')
    expect(e.defaultPrevented).toBe(true)
    expect(onMove).toHaveBeenLastCalledWith('a', 110, 100, { coalesce: true })
    key(card(), 'ArrowUp', { shiftKey: true })
    expect(onMove).toHaveBeenLastCalledWith('a', 100, 50, { coalesce: true })
    expect(status()).toContain('School verplaatst')
  })

  it('met Ctrl of Meta doet de kaart niets', () => {
    const { onMove } = mount({ plan: plan({ x: 100, y: 100 }) })
    const e = key(card(), 'ArrowLeft', { ctrlKey: true })
    expect(e.defaultPrevented).toBe(false)
    expect(onMove).not.toHaveBeenCalled()
  })

  it('tegen de grens: preventDefault maar geen update', () => {
    const { onMove } = mount({ plan: plan({ x: 5000, y: 0 }) })
    const e = key(card(), 'ArrowRight')
    expect(e.defaultPrevented).toBe(true)
    expect(onMove).not.toHaveBeenCalled()
  })

  it('de pijltjes in een knop of veld in de kaart verplaatsen de kaart niet', () => {
    const { onMove } = mount({ plan: plan({ x: 100, y: 100 }) })
    key(host.querySelector('.pv-menubtn')!, 'ArrowRight')
    expect(onMove).not.toHaveBeenCalled()
  })

  it('met een pen sleept alleen de greep, de rest van de kaart niet', () => {
    const { onMove } = mount()
    pointer(card(), 'pointerdown', 100, 100, { pointerType: 'pen' })
    pointer(card(), 'pointermove', 200, 100, { pointerType: 'pen' })
    expect(card().className).not.toContain('pv-dragging')
    pointer(host.querySelector('.pv-grip')!, 'pointerdown', 100, 100, { pointerType: 'pen' })
    pointer(card(), 'pointermove', 200, 100, { pointerType: 'pen' })
    expect(card().className).toContain('pv-dragging')
    pointer(card(), 'pointerup', 200, 100, { pointerType: 'pen' })
    expect(onMove).toHaveBeenCalledTimes(1)
  })

  it('een klik op de menuknop of een verplaatsknop selecteert het onderdeel niet', () => {
    const onSelect = vi.fn()
    mount({ plan: plan({ x: 100, y: 100 }), onSelect })
    const menuBtn = host.querySelector<HTMLButtonElement>('.pv-menubtn')!
    act(() => menuBtn.click())
    act(() => host.querySelectorAll<HTMLButtonElement>('.pv-menu button')[0].click())
    expect(onSelect).not.toHaveBeenCalled()
    act(() => card().click())
    expect(onSelect).toHaveBeenCalledWith('a')
  })

  it('de verplaatsknoppen staan in het menu, hebben een naam uit i18n en verplaatsen met 10', () => {
    const { onMove } = mount({ plan: plan({ x: 100, y: 100 }) })
    const menuBtn = host.querySelector<HTMLButtonElement>('.pv-menubtn')!
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false')
    expect(menuBtn.getAttribute('aria-label')).toBe('Verplaatsen van School')
    expect(host.querySelector<HTMLElement>('.pv-menu')!.hidden).toBe(true)
    act(() => menuBtn.click())
    expect(menuBtn.getAttribute('aria-expanded')).toBe('true')
    expect(menuBtn.getAttribute('aria-controls')).toBe(host.querySelector('.pv-menu')!.id)
    const names = [...host.querySelectorAll('.pv-menu button')].map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual([nlBE['planPreview.verplaatsLinks'], nlBE['planPreview.verplaatsRechts'], nlBE['planPreview.verplaatsOmhoog'], nlBE['planPreview.verplaatsOmlaag']])
    act(() => host.querySelectorAll<HTMLButtonElement>('.pv-menu button')[3].click())
    expect(onMove).toHaveBeenLastCalledWith('a', 100, 110, { coalesce: true })
    expect(status()).toContain('School verplaatst')
    // Escape sluit het menu en laat de focus op de menuknop.
    key(host.querySelector('.pv-menu button')!, 'Escape')
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false')
  })

  it('de kaart is één tabstop met een naam en een rolbeschrijving', () => {
    mount()
    expect(card().getAttribute('role')).toBe('group')
    expect(card().getAttribute('aria-label')).toBe('School')
    expect(card().getAttribute('aria-roledescription')).toBe('kaart')
    expect(card().tabIndex).toBe(0)
    expect(host.querySelector(`#${card().getAttribute('aria-describedby')}`)).not.toBeNull()
  })
})

describe('Automatisch schikken', () => {
  const button = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Automatisch schikken')!

  it('is disabled zonder eigen posities', () => {
    mount()
    expect(button().disabled).toBe(true)
  })

  it('wist de posities via de store en meldt het in het aria-live-gebied', () => {
    const { onArrange } = mount({ plan: plan({ x: 10, y: 20 }) })
    expect(button().disabled).toBe(false)
    act(() => button().click())
    expect(onArrange).toHaveBeenCalledTimes(1)
    expect(status()).toBe('De mindmap is opnieuw geschikt.')
    expect(host.querySelector('[role="status"]')!.getAttribute('aria-live')).toBe('polite')
  })
})

describe('review #131: capture, schaal, focusring, greep', () => {
  it('zet setPointerCapture pas als de sleepdrempel gehaald is, zodat een klik op een link of knop aankomt', () => {
    mount()
    const capture = vi.fn()
    card().setPointerCapture = capture
    pointer(card(), 'pointerdown', 100, 100)
    expect(capture).not.toHaveBeenCalled()
    pointer(card(), 'pointermove', 102, 100) // onder de drempel
    expect(capture).not.toHaveBeenCalled()
    pointer(card(), 'pointermove', 140, 100)
    expect(capture).toHaveBeenCalledTimes(1)
    pointer(card(), 'pointermove', 160, 100)
    expect(capture).toHaveBeenCalledTimes(1)
    pointer(card(), 'pointerup', 160, 100)
  })

  it('een klik zonder slepen zet nooit een capture', () => {
    mount()
    const capture = vi.fn()
    card().setPointerCapture = capture
    pointer(card(), 'pointerdown', 100, 100)
    pointer(card(), 'pointerup', 100, 100)
    expect(capture).not.toHaveBeenCalled()
  })

  const refitKnop = () => host.querySelector<HTMLElement>(`button[aria-label="${nlBE['planPreview.pasInVenster']}"]`)!

  it('na een verplaatsing blijft de schaal staan tot de gebruiker opnieuw inpast', () => {
    mount({ plan: plan({ x: 100, y: 100 }) })
    expect(refitKnop().getAttribute('aria-disabled')).toBe('true')
    pointer(card(), 'pointerdown', 100, 100)
    pointer(card(), 'pointermove', 200, 100)
    pointer(card(), 'pointerup', 200, 100)
    expect(refitKnop().getAttribute('aria-disabled')).toBe('false') // vastgezet: "Hele mindmap tonen" is er weer
    act(() => refitKnop().click())
    expect(refitKnop().getAttribute('aria-disabled')).toBe('true')
  })

  it('Automatisch schikken en de toets 0 passen opnieuw in', () => {
    mount({ plan: plan({ x: 100, y: 100 }) })
    key(card(), 'ArrowRight')
    expect(refitKnop().getAttribute('aria-disabled')).toBe('false')
    key(host.querySelector('.pv-viewport')!, '0')
    expect(refitKnop().getAttribute('aria-disabled')).toBe('true')
    key(card(), 'ArrowRight')
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Automatisch schikken')!.click())
    expect(refitKnop().getAttribute('aria-disabled')).toBe('true')
  })

  it('de focusring van kaart en knoppen gebruikt --focus, en die van de kaart compenseert de zoom met --pv-inv', () => {
    const kaart = css.match(/\.pv-card:focus-visible\s*\{[^}]*\}/)![0]
    expect(kaart).toContain('var(--focus)')
    expect(kaart).toContain('var(--pv-inv')
    expect(kaart).not.toContain('--sheet-line')
    const knop = css.match(/\.pv-btn:focus-visible[^{]*\{[^}]*\}/)![0]
    expect(knop).toContain('var(--focus)')
    expect(knop).not.toContain('--sheet-line')
  })

  it('een klik op de greep gedraagt zich als een klik op de kaart; een klik op de menuknop niet', () => {
    const onSelect = vi.fn()
    mount({ plan: plan({ x: 100, y: 100 }), onSelect })
    const grip = host.querySelector<HTMLElement>('.pv-grip')!
    pointer(grip, 'pointerdown', 10, 10)
    pointer(grip, 'pointerup', 10, 10)
    act(() => grip.click())
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith('a')
    act(() => host.querySelector<HTMLButtonElement>('.pv-menubtn')!.click())
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('na een sleepbeweging op de greep volgt geen klik die selecteert', () => {
    const onSelect = vi.fn()
    mount({ plan: plan({ x: 100, y: 100 }), onSelect })
    const grip = host.querySelector<HTMLElement>('.pv-grip')!
    pointer(grip, 'pointerdown', 10, 10)
    pointer(card(), 'pointermove', 90, 10)
    pointer(card(), 'pointerup', 90, 10)
    act(() => grip.click())
    expect(onSelect).not.toHaveBeenCalled()
  })
})

describe('het werkvlak (B-53)', () => {
  it('toont de bewerkweergave met de bladrand en label, en in alleen-lezen niet', () => {
    mount()
    expect(host.querySelector('.pv-viewport')!.className).toContain('pv-werkvlak')
    expect(host.querySelector('.pv-edge-label')!.textContent).toBe('Rand van het A4-blad')
    act(() => root!.unmount())
    host.remove()
    mount({ readOnly: true })
    expect(host.querySelector('.pv-viewport')!.className).not.toContain('pv-werkvlak')
    expect(host.querySelector('.pv-edge')).toBeNull()
  })

  it('heeft stippen in stappen van 24 px op het verzonken vlak, en laat het afdrukblad wit en zacht', () => {
    expect(css).toMatch(/\.pv-werkvlak \{[^}]*radial-gradient\([^}]*background-size: 24px 24px/)
    expect(css).toMatch(/\.pv-viewport \{[^}]*var\(--sunken\)/)
    // Alleen buiten het exporteren: .pv-exporting laat de witte kaarten met de zachte kleur (var(--pv-soft)) staan.
    expect(css).toContain('.pv-werkvlak .pv-sheet:not(.pv-exporting) .pv-card')
    expect(css).toContain('.pv-exporting .pv-edge { display: none; }')
  })
})
