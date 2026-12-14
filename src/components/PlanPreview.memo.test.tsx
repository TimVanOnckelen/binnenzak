import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { FamilyPlan } from '../types'

// Telt de aanroepen van sanitizeHtml, maar laat de echte sanitizer zijn werk doen.
vi.mock('../sanitize', async (importOriginal) => {
  const real = await importOriginal<typeof import('../sanitize')>()
  return { ...real, sanitizeHtml: vi.fn(real.sanitizeHtml) }
})

const { sanitizeHtml } = await import('../sanitize')
const { PlanPreview } = await import('./PlanPreview')
const spy = vi.mocked(sanitizeHtml)

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // jsdom heeft geen ResizeObserver; de preview gebruikt die alleen om te schalen.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})

let root: Root | undefined
afterEach(() => act(() => root?.unmount()))

const plan = (second = '<p>twee</p>'): FamilyPlan => ({
  id: 'p',
  familyMember: { id: 'm', name: 'Sam' },
  aspects: [
    {
      id: 'a',
      title: 'School',
      color: '#FF6B6B',
      details: [
        { id: 'd1', content: '<p>een</p><img src="https://tracker.example/p.png">', sections: [{ id: 's', title: 'K', content: '<p>kolom</p>' }] },
        { id: 'd2', content: second },
      ],
    },
  ],
  createdAt: new Date(0),
  updatedAt: new Date(0),
})

describe('PlanPreview: sanitizing per detail gememoïseerd (#4)', () => {
  it('sanitizet niet opnieuw bij een rerender met dezelfde inhoud', () => {
    const host = document.createElement('div')
    root = createRoot(host)
    act(() => root!.render(<PlanPreview plan={plan()} pageSize="A4" orientation="landscape" activeId={null} />))
    expect(host.innerHTML).toContain('<p>een</p>')
    expect(host.innerHTML).not.toContain('tracker.example')
    spy.mockClear()
    // Nieuw plan-object (zoals na elke update in de store), zelfde inhoud, andere actieve kaart.
    act(() => root!.render(<PlanPreview plan={plan()} pageSize="A4" orientation="landscape" activeId="a" />))
    expect(spy).not.toHaveBeenCalled()
  })

  it('sanitizet alleen het gewijzigde detail opnieuw', () => {
    const host = document.createElement('div')
    root = createRoot(host)
    act(() => root!.render(<PlanPreview plan={plan()} pageSize="A4" orientation="landscape" />))
    spy.mockClear()
    act(() => root!.render(<PlanPreview plan={plan('<p>gewijzigd</p>')} pageSize="A4" orientation="landscape" />))
    expect(spy.mock.calls.map((c) => c[0])).toEqual(['<p>gewijzigd</p>'])
    expect(host.innerHTML).toContain('<p>gewijzigd</p>')
  })
})
