import { describe, expect, it } from 'vitest'
import { act, createElement, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import css from './app.css?raw'
import uiCss from '../../../packages/ui/src/ui.css?raw'
import appSource from './App.tsx?raw'
import { NoticeProvider } from './components/Notice'
import { useNotice, type NoticeApi } from './components/useNotice'
import html from '../index.html?raw'
import favicon from '../public/favicon.svg?raw'

// #134: huisstijl. Favicon en app-icoon komen uit de eigen build (ADR-0001, geen extern domein).
const publiek = Object.keys(import.meta.glob('../public/**/*', { query: '?url', import: 'default' }))
const bestaat = (f: string) => publiek.includes(`../public/${f}`)

describe('favicon en app-icoon', () => {
  it('index.html verwijst naar de eigen favicon en het Apple touch icon, zonder vite.svg', () => {
    expect(html).toContain('rel="icon" type="image/svg+xml" href="/favicon.svg"')
    expect(html).toContain('rel="apple-touch-icon" href="/apple-touch-icon.png"')
    expect(html).not.toContain('vite.svg')
    expect(bestaat('vite.svg')).toBe(false)
  })

  it('de iconen staan in public/ (dus in de build), ook de PWA-iconen', () => {
    for (const f of ['favicon.svg', 'apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png']) {
      expect(bestaat(f), f).toBe(true)
    }
  })

  it('verwijst nergens naar een extern domein', () => {
    const links = html.match(/<link[^>]*>/g) ?? []
    for (const l of links) expect(l).not.toMatch(/https?:\/\//)
    expect(favicon).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/)
  })

  it('gebruikt paden die Vite met base meeneemt (geen relatieve ../ of vaste host)', () => {
    expect(html).not.toMatch(/href="(\.\.|https?:)/)
  })
})

// Alle regels waarvan de selector een melding raakt (.notice, .notice-tone, .toast, ...), per stylesheet.
const meldingRegels = (stylesheet: string) =>
  [...stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.(notice|toast)/.test(m[1]))

describe('meldingen en weergaveknoppen in de stylesheet', () => {
  it.each([
    ['app.css', css],
    ['ui.css (NoticeBar)', uiCss],
  ])('geen melding heeft een vaste positie in %s (die kan de werkbalk bedekken)', (_naam, stylesheet) => {
    expect(stylesheet).not.toMatch(/\.toast/)
    const regels = meldingRegels(stylesheet)
    expect(regels.length).toBeGreaterThan(0)
    for (const [, selector, body] of regels) {
      // Sticky voor de smalle weergave is toegestaan (staat in de flow en schuift de werkbalk op).
      expect(body, selector.trim()).not.toMatch(/position:\s*(fixed|absolute)/)
    }
  })

  it('de actieve weergaveknop verschilt ook zonder kleur (vet en rand)', () => {
    expect(css).toMatch(/\.tabs button\[aria-pressed='true'\]\s*\{[^}]*font-weight:\s*600[^}]*border-color/)
  })

  it('de weergaveknoppen zijn minstens 24x24 px', () => {
    expect(css).toMatch(/\.tabs button\s*\{[^}]*min-height:\s*(2[4-9]|[3-9]\d)px[^}]*min-width:\s*24px/)
  })
})

describe('rollen van meldingen', () => {
  it('elke melding staat in een live region met role=status (info, waarschuwing) of role=alert (fout)', () => {
    let api: NoticeApi | undefined
    function Grab() {
      const n = useNotice()
      useEffect(() => { api = n }, [n])
      return null
    }
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    act(() => root.render(createElement(NoticeProvider, null, createElement(Grab))))
    act(() => {
      api!.notify({ tone: 'info', text: 'Info' })
      api!.notify({ tone: 'warning', text: 'Let op' })
      api!.notify({ tone: 'error', text: 'Fout' })
    })
    const meldingen = [...host.querySelectorAll<HTMLElement>('.notice')]
    expect(meldingen).toHaveLength(3)
    for (const m of meldingen) {
      const rol = m.closest('[role]')?.getAttribute('role')
      expect(['status', 'alert'], m.textContent ?? '').toContain(rol)
      expect(rol).toBe(m.classList.contains('notice-error') ? 'alert' : 'status')
    }
    act(() => root.unmount())
    host.remove()
  })
})

describe('weergaveknoppen', () => {
  it('beide knoppen zijn echte knoppen met aria-pressed (Tab, Enter en Spatie doen dan vanzelf mee)', () => {
    const nav = appSource.match(/<nav className="tabs"[\s\S]*?<\/nav>/)![0]
    expect(nav.match(/<Button variant="bare" aria-pressed=\{mode === '(overview|steps)'\}/g)).toHaveLength(2)
    expect(nav).not.toMatch(/onKeyDown|tabIndex|role=/)
  })
})

// #131 onderdeel 4: het blad ligt op een verzonken vlak, met tokens; de afdrukstijl blijft zoals ze was.
describe('het blad op een verzonken vlak', () => {
  const regel = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

  it('het vlak gebruikt het token --sunken en het blad blijft --sheet-bg', () => {
    expect(regel('.pv-viewport')).toContain('background: var(--sunken)')
    expect(css).toMatch(/\.pv-sheet\s*\{[^}]*background: var\(--sheet-bg\)/)
  })

  it('de nieuwe regels voor het blad en de bediening hebben geen hardgecodeerde kleuren', () => {
    const pv = [...css.matchAll(/(?:^|\n)(\.pv-[^{]*)\{([^}]*)\}/g)].filter((m) => !/\.pv-(sheet|photo|name)\b/.test(m[1]))
    for (const [, sel, body] of pv) expect(body, sel).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
  })

  it('de zoomknoppen hebben een rand die 3:1 haalt tegen het vlak (--ink-3 en niet --line-2)', () => {
    expect(regel('.pv-zoom')).toContain('border: 1px solid var(--ink-3)')
  })

  it('de afdrukstijl raakt het voorbeeld niet', () => {
    const print = css.slice(css.indexOf('@media print'))
    expect(print.slice(0, 600)).not.toMatch(/pv-(viewport|stage|tools|status|bar)/)
  })
})
