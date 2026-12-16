import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ViewSwitcher } from './ViewSwitcher'
import { VIEWS, type ViewDefinition, type ViewKey } from '../views/registry'

// Spec docs/specs/weergaven.md §7 en §13.2, bouwplan #158 T1 tot T5.

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
  vi.restoreAllMocks()
})

function render(node: React.ReactNode) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

const TestBoom = () => <p>testboom</p>
/** Een testregister: de echte lijst plus een testweergave, zonder de groep aan te passen (T3). */
const TEST_VIEWS: ViewDefinition[] = [VIEWS[0], { key: 'boom', labelKey: 'weergaven.boom', Component: TestBoom }]

const buttons = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('[role="group"] button')]

describe('ViewSwitcher (#158)', () => {
  it('T1: de groep heeft een toegankelijke naam en precies één knop met aria-pressed="true"', () => {
    const el = render(<ViewSwitcher views={TEST_VIEWS} value="boom" onChange={() => {}} />)
    const group = el.querySelector('[role="group"]')!
    expect(group.getAttribute('aria-label')).toBe('Toon het plan als')
    // Een andere naam dan de bestaande navigatie "Weergave" (spec §7).
    expect(group.getAttribute('aria-label')).not.toBe('Weergave')
    const pressed = buttons(el).filter((b) => b.getAttribute('aria-pressed') === 'true')
    expect(pressed).toHaveLength(1)
    expect(pressed[0].textContent).toBe('Boom')
    expect(buttons(el).map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
  })

  it('T1: ook met een waarde die niet in de lijst staat, staat er precies één knop op ingedrukt (de mindmap)', () => {
    const el = render(<ViewSwitcher views={TEST_VIEWS} value={'kaarten' as ViewKey} onChange={() => {}} />)
    const pressed = buttons(el).filter((b) => b.getAttribute('aria-pressed') === 'true')
    expect(pressed.map((b) => b.textContent)).toEqual(['Mindmap'])
  })

  it('T2: elke knop is een gewone, bereikbare knop; Enter en Spatie werken native op een <button>', () => {
    const onChange = vi.fn()
    const el = render(<ViewSwitcher views={TEST_VIEWS} value="mindmap" onChange={onChange} />)
    for (const b of buttons(el)) {
      // Native <button type="button">: Tab bereikt ze, Enter en Spatie activeren ze (geen eigen toetsenafhandeling).
      expect(b.tagName).toBe('BUTTON')
      expect(b.type).toBe('button')
      expect(b.disabled).toBe(false)
      expect(b.hasAttribute('tabindex')).toBe(false)
      b.focus()
      expect(document.activeElement).toBe(b)
    }
    // Een klik is wat de browser doet bij Enter of Spatie op een knop.
    act(() => buttons(el)[1].click())
    expect(onChange).toHaveBeenCalledWith('boom')
    expect(onChange).toHaveBeenCalledTimes(1)
    // De zichtbare focus komt van de globale :focus-visible-regel; die test de axe- en e2e-run.
    expect(el.querySelector('[role="group"]')!.className).toContain('view-switch')
  })

  it('T3: een testweergave in het register verschijnt als knop zonder aanpassing aan de groep', () => {
    const el = render(<ViewSwitcher views={TEST_VIEWS} value="mindmap" onChange={() => {}} />)
    expect(buttons(el).map((b) => b.textContent)).toEqual(['Mindmap', 'Boom'])
  })

  it('T4: met alleen de mindmap in het register staat de groep niet in de DOM', () => {
    const alleenMindmap = [VIEWS[0]]
    const el = render(<ViewSwitcher views={alleenMindmap} value="mindmap" onChange={() => {}} />)
    expect(alleenMindmap).toHaveLength(1)
    expect(el.querySelector('[role="group"]')).toBeNull()
    expect(el.innerHTML).toBe('')
  })

  it('T5: na het kiezen staat er niets nieuw in localStorage of sessionStorage', () => {
    const before = [Object.keys(localStorage).sort(), Object.keys(sessionStorage).sort()]
    const set = vi.spyOn(Storage.prototype, 'setItem')
    const el = render(<ViewSwitcher views={TEST_VIEWS} value="mindmap" onChange={() => {}} />)
    act(() => buttons(el)[1].click())
    act(() => buttons(el)[0].click())
    expect([Object.keys(localStorage).sort(), Object.keys(sessionStorage).sort()]).toEqual(before)
    expect(set).not.toHaveBeenCalled()
  })

  it('klikken op de al gekozen weergave roept onChange niet aan', () => {
    const onChange = vi.fn()
    const el = render(<ViewSwitcher views={TEST_VIEWS} value="boom" onChange={onChange} />)
    act(() => buttons(el)[1].click())
    expect(onChange).not.toHaveBeenCalled()
  })
})
