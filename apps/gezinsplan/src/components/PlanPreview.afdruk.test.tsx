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

const zonderCommentaar = css.replace(/\/\*[\s\S]*?\*\//g, '')

/** Splitst CSS-tekst op het hoogste niveau in `{ kop, inhoud }`, met een tellertje voor de accolades (ook voor geneste blokken als `@media`). */
const blokken = (tekst: string) => {
  const uit: { kop: string; inhoud: string }[] = []
  let diepte = 0
  let kopStart = 0
  let inhoudStart = 0
  for (let i = 0; i < tekst.length; i++) {
    if (tekst[i] === '{') {
      if (diepte === 0) {
        inhoudStart = i + 1
      }
      diepte++
    } else if (tekst[i] === '}') {
      diepte--
      if (diepte === 0) {
        uit.push({ kop: tekst.slice(kopStart, inhoudStart - 1).trim(), inhoud: tekst.slice(inhoudStart, i) })
        kopStart = i + 1
      }
    }
  }
  expect(diepte).toBe(0) // evenveel openende als sluitende accolades
  return uit
}

const bedieningen = ['pv-grip', 'pv-chrome', 'pv-menu', 'pv-done', 'pv-edge', 'rt-toolbar']

/** Welke bediening verbergt de gegeven regelset met `display: none`? */
const verbergt = (regels: { kop: string; inhoud: string }[], eis: (selector: string) => boolean) => {
  const sel = regels.filter((r) => /display:\s*none/.test(r.inhoud) && eis(r.kop)).map((r) => r.kop)
  return bedieningen.filter((k) => sel.some((x) => x.includes(`.${k}`)))
}

const printBlok = () => {
  const alle = blokken(zonderCommentaar).filter((b) => b.kop === '@media print')
  expect(alle.length).toBeGreaterThan(0) // de stylesheet heeft meer dan één @media print-blok
  return alle.flatMap((b) => blokken(b.inhoud))
}

describe('afdruk en export tonen geen bediening (#133)', () => {
  it('de stylesheet verbergt bij export en bij @media print dezelfde bediening', () => {
    const buiten = blokken(zonderCommentaar).filter((b) => !b.kop.startsWith('@'))
    expect(verbergt(buiten, (k) => k.includes('.pv-exporting'))).toEqual(bedieningen)
    expect(verbergt(printBlok(), () => true)).toEqual(bedieningen)
  })

  it('@media print verbergt de app-schil en de bediening, en toont alleen het afdrukgebied', () => {
    const regels = printBlok()
    const schil = regels.find((r) => r.kop.includes('.notice-main > .app'))
    expect(schil?.inhoud).toMatch(/display:\s*none\s*!important/)
    const toolbar = regels.find((r) => r.kop.includes('.rt-toolbar'))
    expect(toolbar?.inhoud).toMatch(/display:\s*none\s*!important/)
  })

  it('@media print verbergt de presentatie (#35), zodat Ctrl+P tijdens het presenteren een leeg blad geeft', () => {
    const regels = printBlok()
    const pres = regels.find((r) => r.kop.split(',').some((s) => s.trim() === '.presentatie'))
    expect(pres?.inhoud).toMatch(/display:\s*none\s*!important/)
    // Geen latere print-regel mag de presentatie weer zichtbaar maken.
    const zichtbaar = regels.filter((r) => r.kop.includes('.presentatie') && !/display:\s*none/.test(r.inhoud) && /display:/.test(r.inhoud))
    expect(zichtbaar).toEqual([])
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
