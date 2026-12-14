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
