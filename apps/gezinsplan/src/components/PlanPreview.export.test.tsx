// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { PlanPreview, type PlanPreviewHandle } from './PlanPreview'
import type { FamilyPlan } from '../types'

type Opts = { fontEmbedCSS?: string }
const { toSvg, toPng } = vi.hoisted(() => ({
  toSvg: vi.fn<(node: HTMLElement, opts: Opts) => Promise<string>>(async () => 'data:image/svg+xml;charset=utf-8,x'),
  toPng: vi.fn<(node: HTMLElement, opts: Opts) => Promise<string>>(async () => 'data:image/png;base64,x'),
}))
vi.mock('html-to-image', () => ({ toSvg, toPng }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const plan: FamilyPlan = {
  id: 'p',
  familyMember: { id: 'm', name: 'Sam' },
  aspects: [{ id: 'a', title: 'School', color: '#FF6B6B', details: [] }],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

afterEach(() => vi.restoreAllMocks())

// Het lettertype zit als data-URL in de export (#14): een SVG toont offline hetzelfde, en het
// exporteren doet zelf geen enkel netwerkverzoek (ADR-0001).
describe('export met ingebed lettertype', () => {
  it('geeft fontEmbedCSS met ingebed lettertype mee aan toSvg en toPng, zonder netwerkverzoek', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
    HTMLAnchorElement.prototype.click = () => {}
    const ref = createRef<PlanPreviewHandle>()
    const host = document.createElement('div')
    document.body.appendChild(host)
    act(() => createRoot(host).render(<PlanPreview ref={ref} plan={plan} pageSize="A4" orientation="landscape" />))

    await act(async () => {
      await ref.current!.exportSvg()
      await ref.current!.exportPng()
    })

    for (const spy of [toSvg, toPng]) {
      const css = spy.mock.calls[0][1].fontEmbedCSS!
      expect(css).toContain("font-family:'Atkinson Hyperlegible Next'")
      expect(css).toContain('url(data:font/woff2;base64,')
      expect(css).not.toMatch(/https?:/)
    }
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

// PDF voor het dossier (#28): lokaal gemaakt als Blob, zonder enig netwerkverzoek (ADR-0001).
describe('PDF-export', () => {
  it('maakt een PDF-bestand zonder netwerkverzoek', async () => {
    const fetchSpy = vi.fn()
    const beacon = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubGlobal('XMLHttpRequest', fetchSpy)
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
    let blob: Blob | null = null
    URL.createObjectURL = (b: Blob | MediaSource) => ((blob = b as Blob), 'blob:test')
    URL.revokeObjectURL = () => {}
    // jsdom kent geen indeling: één rechthoek per woord volstaat om de tekst in de PDF te zetten.
    Range.prototype.getClientRects = () => [{ left: 5, top: 5, width: 40, height: 14 }] as unknown as DOMRectList
    const names: string[] = []
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      names.push(this.download)
    }
    const ref = createRef<PlanPreviewHandle>()
    const host = document.createElement('div')
    document.body.appendChild(host)
    act(() => createRoot(host).render(<PlanPreview ref={ref} plan={plan} pageSize="A3" orientation="portrait" />))

    let result: { replaced: string[]; tooSmall: boolean } | undefined
    await act(async () => {
      result = await ref.current!.exportPdf({ authors: ['An'], now: new Date('2026-12-15T10:00:00Z') })
    })

    expect(names).toEqual(['Sam-gezinsplan.pdf'])
    const text = new TextDecoder('latin1').decode(await blob!.arrayBuffer())
    expect(text.startsWith('%PDF-')).toBe(true)
    expect(text).toContain('(School)')
    expect(text).toContain('Auteur\\(s\\): An')
    expect(text).toMatch(/MediaBox \[0 0 841\.89\d* 1190\.55\d*\]/)
    expect(result).toEqual({ replaced: [], tooSmall: false })
    // Getagd, met de naam in het midden als H1; geen namen in de documenteigenschappen (ADR-0003 punt 9).
    expect(text).toContain('/MarkInfo << /Marked true >>')
    expect(text).toMatch(/\/H1 << \/MCID \d+ >> BDC\nBT[^]*?\(Sam\) Tj/)
    const infoId = /\/Info (\d+) 0 R/.exec(text)![1]
    const infoObj = new RegExp(`\n${infoId} 0 obj\n(.*)\nendobj`).exec(text)![1].toLowerCase()
    expect(infoObj).not.toContain('/author')
    expect(infoObj).not.toContain('00530061006d') // "Sam" in UTF-16BE
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(beacon).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  // Onleesbaar klein blad: een waarschuwing vóór de download; de export blijft mogelijk.
  it('waarschuwt vóór de download als de tekst onder 6 pt zakt, en exporteert toch', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
    Range.prototype.getClientRects = () => [{ left: 5, top: 5, width: 40, height: 14 }] as unknown as DOMRectList
    // Een enorm blad op een klein papier: de schaal zakt ver.
    const big = { ...plan, aspects: Array.from({ length: 400 }, (_, i) => ({ id: `a${i}`, title: `Domein ${i}`, color: '#FF6B6B', details: [] })) }
    const order: string[] = []
    HTMLAnchorElement.prototype.click = () => void order.push('download')
    URL.createObjectURL = () => 'blob:test'
    URL.revokeObjectURL = () => {}
    const ref = createRef<PlanPreviewHandle>()
    const host = document.createElement('div')
    document.body.appendChild(host)
    act(() => createRoot(host).render(<PlanPreview ref={ref} plan={big} pageSize="A4" orientation="portrait" />))
    let result: { tooSmall: boolean } | undefined
    let pt = 0
    await act(async () => {
      result = await ref.current!.exportPdf({ authors: [], onTooSmall: (x) => ((pt = x), order.push('waarschuwing')) })
    })
    expect(result?.tooSmall).toBe(true)
    expect(pt).toBeLessThan(6)
    expect(order).toEqual(['waarschuwing', 'download'])
    vi.unstubAllGlobals()
  })
})
