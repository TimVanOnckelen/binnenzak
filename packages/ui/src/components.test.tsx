// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { AppHeader, AppIcon, Button, NoticeBar, StorageBadge, TextField, fontEmbedCSS } from './index'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mount = (el: React.ReactElement) => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  act(() => createRoot(host).render(el))
  return host
}

describe('Button', () => {
  it('is standaard type=button en kent varianten', () => {
    const html = renderToStaticMarkup(<Button variant="primary">Ok</Button>)
    expect(html).toContain('type="button"')
    expect(html).toContain('class="btn btn-ink"')
  })
  it('geeft kliks door', () => {
    const onClick = vi.fn()
    const host = mount(<Button onClick={onClick}>Ok</Button>)
    act(() => host.querySelector('button')!.click())
    expect(onClick).toHaveBeenCalledOnce()
  })
})

describe('AppIcon', () => {
  it('verbergt het pictogram voor schermlezers', () => {
    const Svg = (p: React.SVGAttributes<SVGElement>) => <svg {...p} />
    expect(renderToStaticMarkup(<AppIcon icon={Svg} />)).toContain('aria-hidden="true"')
  })
})

describe('AppHeader', () => {
  it('is een banner met de naam', () => {
    const html = renderToStaticMarkup(<AppHeader name="Gezinsplan"><span>x</span></AppHeader>)
    expect(html).toMatch(/^<header class="topbar"><span class="wordmark">Gezinsplan<\/span><span>x<\/span><\/header>$/)
  })
})

describe('NoticeBar', () => {
  it('sluit met Escape en met de sluitknop, en toont de toon in woorden', () => {
    const onClose = vi.fn()
    const host = mount(<NoticeBar tone="error" text="Mislukt" onClose={onClose} />)
    expect(host.textContent).toContain('Fout')
    act(() => host.querySelector('button')!.click())
    act(() => {
      host.querySelector('.notice')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('StorageBadge', () => {
  it('toont plaats en status in woorden', () => {
    const html = renderToStaticMarkup(<StorageBadge place="Op dit toestel" status="Niet bewaard" state="pending" onClick={() => {}} />)
    expect(html).toContain('Op dit toestel')
    expect(html).toContain('Niet bewaard')
    expect(html).toContain('data-state="pending"')
  })
})

describe('TextField', () => {
  it('koppelt label, hint en fout aan het veld', () => {
    const host = mount(<TextField label="Naam" hint="Voornaam" error="Verplicht" />)
    const input = host.querySelector('input')!
    expect(host.querySelector('label')!.htmlFor).toBe(input.id)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const ids = input.getAttribute('aria-describedby')!.split(' ')
    expect(ids.map((i) => document.getElementById(i)?.textContent)).toEqual(['Voornaam', 'Verplicht'])
  })
})

describe('fontEmbedCSS', () => {
  it('bevat het lettertype volledig ingebed, zonder externe verwijzing', () => {
    const css = fontEmbedCSS()
    expect(css).toContain("font-family:'Atkinson Hyperlegible Next'")
    expect(css.match(/url\(data:font\/woff2;base64,/g)?.length).toBe(3)
    expect(css).not.toMatch(/https?:|url\((?!data:)/)
  })
})
