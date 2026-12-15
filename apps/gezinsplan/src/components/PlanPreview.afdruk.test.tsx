// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import css from '../app.css?raw'
import { PlanPreview, type PlanPreviewHandle } from './PlanPreview'
import { NoticeContext } from './useNotice'
import type { FamilyPlan } from '../types'

const { toSvg, toPng, seen } = vi.hoisted(() => ({
  seen: [] as { classes: string; editing: boolean; hasDone: boolean }[],
  toSvg: vi.fn(),
  toPng: vi.fn(),
}))
const spy = (node: HTMLElement) => {
  seen.push({ classes: node.className, editing: !!node.querySelector('.pv-editing'), hasDone: !!node.querySelector('.pv-done') })
  return Promise.resolve('data:image/png;base64,x')
}
toSvg.mockImplementation(spy)
toPng.mockImplementation(spy)
vi.mock('html-to-image', () => ({ toSvg, toPng }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const basis: FamilyPlan = {
  id: 'p',
  familyMember: { id: 'm', name: 'Sam' },
  aspects: [
    { id: 'a', title: 'School', color: '#FF6B6B', details: [{ id: 'd', content: '<p>x</p>' }], x: 4000, y: -3000 },
    { id: 'b', title: 'Thuis', color: '#7FDDD4', details: [] },
  ],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

afterEach(() => {
  seen.length = 0
  vi.unstubAllGlobals()
})

/** De selectorlijsten van alle regels met `display: none` binnen de gegeven context (`.pv-exporting` of `@media print`). */
const verborgen = (context: 'export' | 'print') => {
  const bron = context === 'print' ? css.slice(css.indexOf('@media print {'), css.indexOf('}\n', css.indexOf('@media print {') + 400)) : css
  const regels = [...bron.matchAll(/([^{}]+)\{([^{}]*display:\s*none[^{}]*)\}/g)].map((m) => m[1])
  const bedieningen = ['pv-grip', 'pv-chrome', 'pv-menu', 'pv-done', 'pv-edge']
  return bedieningen.filter((k) => regels.some((r) => (context === 'export' ? r.includes('.pv-exporting') : true) && r.includes(`.${k}`)))
}

describe('afdruk en export tonen geen bediening (#133)', () => {
  it('de stylesheet verbergt bij export en bij @media print dezelfde bediening', () => {
    const verwacht = ['pv-grip', 'pv-chrome', 'pv-menu', 'pv-done', 'pv-edge']
    expect(verborgen('export')).toEqual(verwacht)
    expect(verborgen('print')).toEqual(verwacht)
    // "Automatisch schikken", de zoomknoppen en de statusregel staan niet in het blad: ze zitten in `.app`, dat bij het afdrukken verdwijnt.
    const print = css.slice(css.indexOf('@media print {'), css.indexOf('@media print {') + 800)
    expect(print).toContain('.notice-main > .app')
    expect(print).toContain('.rt-toolbar')
  })

  it('PNG en SVG worden gemaakt met .pv-exporting, ook terwijl een bubble in bewerkmodus staat', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
    HTMLAnchorElement.prototype.click = () => {}
    const ref = createRef<PlanPreviewHandle>()
    const host = document.createElement('div')
    document.body.appendChild(host)
    function Harness() {
      const [plan, setPlan] = useState(basis)
      return (
        <NoticeContext.Provider value={{ notify: () => {}, dismiss: () => {}, close: () => {} }}>
          <PlanPreview ref={ref} plan={plan} pageSize="A4" orientation="portrait" onMove={() => {}} onEdit={(r) => { const n = structuredClone(plan); r(n); setPlan(n) }} />
        </NoticeContext.Provider>
      )
    }
    act(() => createRoot(host).render(<Harness />))
    const kaart = host.querySelector<HTMLElement>('[data-card="a"]')!
    await act(async () => {
      kaart.click()
    })
    expect(host.querySelector('.pv-editing')).not.toBeNull()
    expect(host.querySelector('.pv-done')).not.toBeNull()

    await act(async () => {
      await ref.current!.exportPng()
      await ref.current!.exportSvg()
      await ref.current!.renderPng()
    })
    expect(seen).toHaveLength(3)
    for (const s of seen) {
      expect(s.classes).toContain('pv-exporting')
      expect(s.editing).toBe(true) // de bewerkmodus bleef staan; de stylesheet verbergt de bediening
    }
    // Na het exporteren is de klasse weer weg: het werkvlak is niet blijvend veranderd.
    expect(host.querySelector('.pv-sheet')!.className).not.toContain('pv-exporting')
  })
})
