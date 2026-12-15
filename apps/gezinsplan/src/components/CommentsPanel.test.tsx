import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, createRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Comment } from '@binnenzak/core'
import { CommentsPanel, type CommentsPanelProps } from './CommentsPanel'
import type { FamilyPlan } from '../types'

const node = '00000000-0000-4000-8000-000000000001'
const plan: FamilyPlan = {
  id: 'p',
  familyMember: { id: node, name: 'Sam' },
  aspects: [{ id: 'a', title: 'School', color: '#FF6B6B', details: [] }],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}
const props: CommentsPanelProps = {
  plan, comments: [], history: [], author: null, readOnly: false, shared: false,
  onAuthor: vi.fn(), onAdd: vi.fn(), onResolve: vi.fn(), onClose: vi.fn(),
}
const comment = (id: string, by: string, extra: Partial<Comment> = {}): Comment => ({
  id, nodeId: node, by, at: '2026-01-01T10:00:00Z', text: `tekst van ${by}`, resolved: false, ...extra,
})

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
  vi.useRealTimers()
})

function render(ui: React.ReactNode) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(ui))
  return host
}

/** Paneel met echte state voor opmerkingen, zoals de store het doet. */
function Live({ initial, onlyOpen = false }: { initial: Comment[]; onlyOpen?: boolean }) {
  const [comments, setComments] = useState(initial)
  return (
    <CommentsPanel
      {...props}
      comments={comments}
      initialOnlyOpen={onlyOpen}
      onAdd={(nodeId, text) => setComments((cs) => [...cs, comment(`n${cs.length}`, 'Ik', { nodeId, text })])}
      onResolve={(id, resolved) => setComments((cs) => cs.map((c) => (c.id === id ? { ...c, resolved } : c)))}
    />
  )
}

const status = (el: HTMLElement) => (el.querySelector('[role="status"]')?.textContent ?? '').trim()
const click = (el: Element | null | undefined) => act(() => (el as HTMLElement).click())

describe('CommentsPanel', () => {
  it('toont wie wat wanneer deed, nieuwste eerst, en een opmerking over een verdwenen onderdeel', () => {
    const html = renderToStaticMarkup(
      <CommentsPanel
        {...props}
        comments={[{ id: 'c', nodeId: 'weg', by: 'An', at: '2026-01-01T10:00:00Z', text: '<b>x</b>', resolved: false }]}
        history={[
          { by: 'An', at: '2026-01-01T09:00:00Z', summary: 'Plan bewerkt' },
          { by: null, at: '2026-01-01T11:00:00Z', summary: 'Opmerking geplaatst' },
        ]}
      />,
    )
    expect(html).toContain('An: Plan bewerkt')
    expect(html).toContain('Onbekend: Opmerking geplaatst')
    expect(html.indexOf('Opmerking geplaatst')).toBeLessThan(html.indexOf('Plan bewerkt'))
    expect(html).toContain('niet meer in het plan')
    // Tekst van een opmerking wordt als tekst getoond, nooit als HTML.
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
  })

  it('toont geen formulier in alleen-lezen', () => {
    expect(renderToStaticMarkup(<CommentsPanel {...props} readOnly />)).not.toContain('<form')
  })

  it('zegt eerlijk waar de naam bewaard wordt (review #24 punt 3)', () => {
    // Persoonlijk toestel: de naam gaat mee in het plan, dus ook in de lokale opslag.
    expect(renderToStaticMarkup(<CommentsPanel {...props} />)).toContain('lokale opslag van deze browser')
    expect(renderToStaticMarkup(<CommentsPanel {...props} />)).not.toContain('blijft niet op dit toestel bewaard')
    // Gedeeld toestel: alleen in het geheugen van het tabblad.
    expect(renderToStaticMarkup(<CommentsPanel {...props} shared />)).toContain('geheugen van dit tabblad')
  })

  it('zet de focus terug op de knop die het paneel opende, bij sluiten en bij Escape (WCAG 2.4.3)', () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    const returnFocus = createRef<HTMLButtonElement>() as { current: HTMLButtonElement | null }
    returnFocus.current = opener
    const onClose = vi.fn()
    const el = render(<CommentsPanel {...props} onClose={onClose} returnFocusRef={returnFocus} />)
    expect(document.activeElement?.tagName).toBe('H2')
    click(el.querySelector('button[aria-label="Opmerkingen sluiten"]'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(opener)

    ;(el.querySelector('h2') as HTMLElement).focus()
    act(() => el.querySelector('aside')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('meldt plaatsen, oplossen en heropenen in een statusregio (WCAG 4.1.3)', () => {
    const el = render(<Live initial={[comment('c1', 'An')]} />)
    expect(el.querySelector('[role="status"]')).not.toBeNull()
    const textarea = el.querySelector('textarea')!
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(textarea, 'nieuw')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => el.querySelector('form')!.requestSubmit())
    expect(status(el)).toBe('Opmerking geplaatst.')

    click(el.querySelector('.comment button'))
    expect(status(el)).toBe('Opmerking gemarkeerd als opgelost.')
    click(el.querySelector('.comment button'))
    expect(status(el)).toBe('Opmerking opnieuw geopend.')
  })

  it('zet de focus op de lijst als de opgeloste opmerking uit het filter verdwijnt', () => {
    const el = render(<Live initial={[comment('c1', 'An')]} onlyOpen />)
    const button = el.querySelector<HTMLButtonElement>('.comment button')!
    button.focus()
    click(button)
    expect(el.querySelector('.comment')).toBeNull()
    expect(document.activeElement?.tagName).toBe('H3')
  })

  it('koppelt elke knop aan zijn opmerking en heeft een tikdoel zonder inline-opvulling (WCAG 2.4.6, 2.5.8)', () => {
    const el = render(<CommentsPanel {...props} comments={[comment('c1', 'An'), comment('c2', 'Bo')]} />)
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('.comment button')]
    expect(buttons).toHaveLength(2)
    const described = buttons.map((b) =>
      (b.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' '),
    )
    expect(described[0]).toContain('An')
    expect(described[1]).toContain('Bo')
    for (const b of buttons) expect(b.classList.contains('inline')).toBe(false)
  })
})
