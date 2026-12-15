import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { FamilyPlan } from '../types'
import { PlanPreview } from './PlanPreview'
import { NoticeContext } from './useNotice'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // jsdom mist layout-API's die ProseMirror bij scrollIntoView gebruikt.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})

let root: Root | undefined
let host: HTMLElement
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

const XSS = '<p>ok</p><img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script><img src="https://evil.example/t.png">'
const base = (): FamilyPlan => ({
  id: 'p',
  familyMember: { id: 'm', name: 'Sam' },
  aspects: [
    { id: 'a', title: 'School', color: '#FF6B6B', details: [{ id: 'd', content: '<p>Huiswerk</p>' }] },
    { id: 'b', title: 'Thuis', color: '#7FDDD4', details: [{ id: 'e', content: XSS }] },
  ],
  createdAt: new Date(0),
  updatedAt: new Date(0),
})

function mount(props: Partial<React.ComponentProps<typeof PlanPreview>> = {}) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  const onMove = vi.fn()
  const onEdit = vi.fn()
  const latest = { plan: base() }
  function Harness() {
    const [plan, setPlan] = useState(base)
    return (
      <NoticeContext.Provider value={{ notify: () => {}, dismiss: () => {}, close: () => {} }}>
      <PlanPreview
        plan={plan}
        pageSize="A4"
        orientation="landscape"
        onMove={onMove}
        onEdit={(recipe, key) => {
          onEdit(key)
          const next = structuredClone(plan)
          recipe(next)
          latest.plan = next
          setPlan(next)
        }}
        {...props}
      />
      </NoticeContext.Provider>
    )
  }
  act(() => root!.render(<Harness />))
  return { onMove, onEdit, latest }
}

const card = (id = 'a') => host.querySelector<HTMLElement>(`[data-card="${id}"]`)!
const titleInput = (id = 'a') => host.querySelector<HTMLInputElement>(`[data-card="${id}"] .pv-title-input`)
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
  act(() => void el.dispatchEvent(e))
  return e
}
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))))

function pointer(el: Element, type: string, x: number, y: number) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })
  Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: 'mouse' } })
  act(() => void el.dispatchEvent(e))
}

describe('bewerken in de bubble (#132)', () => {
  it('opent met Enter, zet de focus op het titelveld en sluit met Escape terug op de kaart', async () => {
    mount()
    card().focus()
    expect(titleInput()).toBeNull()
    const e = key(card(), 'Enter')
    expect(e.defaultPrevented).toBe(true)
    await tick()
    expect(titleInput()).not.toBeNull()
    expect(document.activeElement).toBe(titleInput())
    key(titleInput()!, 'Escape')
    await tick()
    expect(titleInput()).toBeNull()
    expect(document.activeElement).toBe(card())
  })

  it('opent met een klik en sluit met Klaar, met de focus terug op de kaart', async () => {
    mount()
    act(() => void card().click())
    await tick()
    expect(titleInput()).not.toBeNull()
    const klaar = [...card().querySelectorAll('button')].find((b) => b.textContent === 'Klaar')!
    act(() => void klaar.click())
    await tick()
    expect(titleInput()).toBeNull()
    expect(document.activeElement).toBe(card())
  })

  it('sluit bij een klik buiten de kaart, en bij Tab uit de kaart', async () => {
    mount()
    act(() => void card().click())
    await tick()
    pointer(card('b'), 'pointerdown', 5, 5)
    expect(titleInput()).toBeNull()

    act(() => void card().click())
    await tick()
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    act(() => void titleInput()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside })))
    expect(titleInput()).toBeNull()
    outside.remove()
  })

  it('verplaatst de kaart niet bij tekst selecteren met de muis in bewerkmodus', async () => {
    const { onMove } = mount()
    act(() => void card().click())
    await tick()
    const input = titleInput()!
    pointer(input, 'pointerdown', 100, 100)
    pointer(input, 'pointermove', 160, 140)
    pointer(input, 'pointerup', 160, 140)
    expect(onMove).not.toHaveBeenCalled()
    expect(card().classList.contains('pv-dragging')).toBe(false)
    expect(card().classList.contains('pv-draggable')).toBe(false)
  })

  it('stuurt een tekstwijziging als store-update met een coalesce-sleutel', async () => {
    const { onEdit, latest } = mount()
    act(() => void card().click())
    await tick()
    const input = titleInput()!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, 'Schoolwerk')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(onEdit).toHaveBeenCalledWith('title-a')
    expect(latest.plan.aspects[0].title).toBe('Schoolwerk')
    expect(card().querySelector<HTMLInputElement>('.pv-title-input')!.value).toBe('Schoolwerk')
  })

  it('opent geen bewerkmodus in alleen-lezen', async () => {
    const { onEdit } = mount({ readOnly: true })
    act(() => void card().click())
    key(card(), 'Enter')
    await tick()
    expect(titleInput()).toBeNull()
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('toont geplakte of bestaande HTML in bewerkmodus gesaniteerd', async () => {
    mount()
    act(() => void card('b').click())
    await tick()
    expect(host.innerHTML).toContain('ok')
    expect(host.innerHTML).not.toMatch(/onerror|<script|evil\.example/i)
    expect((window as { __pwned?: number }).__pwned).toBeUndefined()
  })

  it('zoomt niet bij +, - of 0 typen in het titelveld, wel op de viewport (WCAG 2.1.4)', async () => {
    mount()
    act(() => void card().click())
    await tick()
    const uit = () => host.querySelector('button[aria-label="Uitzoomen"]')!.getAttribute('aria-disabled')
    expect(uit()).toBe('true')
    for (const k of ['+', '=', '-', '0']) key(titleInput()!, k)
    expect(uit()).toBe('true')
    key(host.querySelector('.pv-viewport')!, '+')
    expect(uit()).toBe('false')
  })

  it('sluit de kaart niet met Escape vanuit de rich-text-editor', async () => {
    mount()
    act(() => void card().click())
    await tick()
    const ce = document.createElement('div')
    ce.setAttribute('contenteditable', 'true')
    card().appendChild(ce)
    key(ce, 'Escape')
    await tick()
    expect(titleInput()).not.toBeNull()
    ce.remove()
  })

  it('Escape in de echte editor zet de focus terug op het veld en een tweede Escape sluit de kaart', async () => {
    mount()
    act(() => void card().click())
    await tick()
    const view = card().querySelector<HTMLElement>('.pv-point .rt-view')!
    act(() => view.click())
    await tick()
    const ce = card().querySelector<HTMLElement>('[contenteditable="true"]')!
    expect(ce).not.toBeNull()
    ce.focus()
    key(ce, 'Escape')
    await tick()
    expect(titleInput()).not.toBeNull()
    expect(card().querySelector('[contenteditable="true"]')).toBeNull()
    expect(document.activeElement).not.toBe(document.body)
    expect(card().contains(document.activeElement)).toBe(true)
    key(document.activeElement as HTMLElement, 'Escape')
    await tick()
    expect(titleInput()).toBeNull()
  })
})
