// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import axe from 'axe-core'
import { AppHeader, AppIcon, Button, Checkbox, NoticeBar, StorageBadge, StorageTable, TextField, TierSummaryView, fontEmbedCSS, type TierSummaryTexts } from './index'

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
  it('geeft de ref door aan de knop (React 19)', () => {
    const ref = createRef<HTMLButtonElement>()
    mount(<Button ref={ref}>Ok</Button>)
    expect(ref.current).toBeInstanceOf(HTMLButtonElement)
  })
  it.each([
    ['default', 'btn'],
    ['primary', 'btn btn-ink'],
    ['danger', 'btn btn-danger'],
    ['plain', 'btn-plain'],
    ['link', 'link-btn'],
    ['link-muted', 'link-btn muted'],
    ['icon', 'icon-btn'],
  ] as const)('variant %s geeft klasse %s', (variant, klasse) => {
    expect(renderToStaticMarkup(<Button variant={variant}>Ok</Button>)).toContain(`class="${klasse}"`)
  })
  it('bare heeft geen eigen klasse, maar neemt className over', () => {
    const html = renderToStaticMarkup(<Button variant="bare" className="tab">Ok</Button>)
    expect(html).toContain('class="tab"')
  })
  it('voegt small en inline toe en laat type=submit toe', () => {
    const html = renderToStaticMarkup(<Button variant="icon" small inline type="submit" aria-label="Sluiten">x</Button>)
    expect(html).toContain('class="icon-btn small inline"')
    expect(html).toContain('type="submit"')
  })
})

describe('Checkbox', () => {
  it('koppelt de tekst aan het vakje en schakelt bij een klik op de tekst', () => {
    const onChange = vi.fn()
    const host = mount(<Checkbox label="Wonen" checked={false} onChange={onChange} />)
    const label = host.querySelector('label')!
    expect(label.querySelector('input')?.type).toBe('checkbox')
    expect(label.textContent).toBe('Wonen')
    act(() => label.click())
    expect(onChange).toHaveBeenCalledOnce()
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
    expect(html).toMatch(/^<header class="topbar"><span class="wordmark">.*<\/span><span>x<\/span><\/header>$/)
    expect(html).toContain('<header class="topbar">')
  })

  it('toont het logo (decoratief) en "binnenzak" met de app-naam', () => {
    const host = mount(<AppHeader name="Gezinsplan" />)
    expect(host.querySelector('svg.logo')?.getAttribute('aria-hidden')).toBe('true')
    expect(host.querySelector('.wordmark')!.textContent).toBe('binnenzak Gezinsplan')
    expect(host.querySelector('svg.logo path')?.getAttribute('fill')).toBe('var(--voering)')
  })

  it('verbergt het scheidingsteken voor schermlezers en gebruikt een token voor het briefje', () => {
    const host = mount(<AppHeader name="Gezinsplan" />)
    // Geen ' | ' in de tekst: de lijn is CSS, dus een schermlezer leest "binnenzak Gezinsplan".
    expect(host.querySelector('.wordmark')!.textContent).toBe('binnenzak Gezinsplan')
    expect(host.querySelector('.wordmark-sep')).toBeNull()
    expect(host.querySelector('.wordmark-app')!.textContent).toBe('Gezinsplan')
    const fills = [...host.querySelectorAll('svg.logo [fill]')].map((n) => n.getAttribute('fill'))
    expect(fills).toContain('var(--briefje)')
    expect(fills.filter((f) => /^#/.test(f!))).toEqual([])
  })

  it('zet het merk er één keer als de naam het merk zelf is', () => {
    const host = mount(<AppHeader name="binnenzak" />)
    expect(host.querySelector('.wordmark')!.textContent).toBe('binnenzak')
  })

  it('zet geen title-attribuut op de kop', () => {
    const html = renderToStaticMarkup(<AppHeader name="Gezinsplan" />)
    expect(html).not.toContain('title=')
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

// Bouwplan #20, BH3–BH5. De teksten komen van de app (i18n); hier testwaarden.
const TIER_TEXTS: TierSummaryTexts = {
  heading: 'Staffel en gebruikers',
  tier: 'Staffel',
  limit: 'Grens',
  active: 'Actieve gebruikers',
  status: 'Status',
  noLimit: 'Geen vaste grens',
  statusText: {
    binnen: 'Binnen de staffel',
    overschreden: 'Boven de staffel',
    'zwaar-overschreden': 'Meer dan 25% boven de staffel',
    onbekend: 'Onbekende staffel',
  },
  notice: 'Niemand wordt geblokkeerd. De staffel wordt aangepast bij de verlenging.',
  noticeClose: 'Melding sluiten',
}

describe('TierSummaryView', () => {
  const tier = (status: 'binnen' | 'overschreden' | 'zwaar-overschreden' | 'onbekend', active = 27, limit: number | null = 25) =>
    mount(<TierSummaryView texts={TIER_TEXTS} tier="tot-25" limit={limit} active={active} status={status} />)

  it('BH3: toont het aantal, de staffel, de grens en de status in tekst (niet alleen in kleur)', () => {
    const host = tier('binnen', 12)
    const pairs = [...host.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
    expect(pairs).toEqual([
      ['Staffel', 'tot-25'],
      ['Grens', '25'],
      ['Actieve gebruikers', '12'],
      ['Status', 'Binnen de staffel'],
    ])
    expect(host.querySelector('h2')?.textContent).toBe('Staffel en gebruikers')
    expect(host.querySelector('section')?.getAttribute('aria-labelledby')).toBe(host.querySelector('h2')?.id)
    expect(host.querySelector('[data-status]')?.getAttribute('data-status')).toBe('binnen')
  })

  it('BH3: zonder vaste grens toont het een tekst in plaats van een getal', () => {
    const host = tier('onbekend', 3, null)
    expect(host.textContent).toContain('Geen vaste grens')
    expect(host.textContent).toContain('Onbekende staffel')
    expect(host.querySelector('.notice')).toBeNull()
  })

  it('BH4: binnen de staffel geen melding', () => {
    expect(tier('binnen', 25).querySelector('.notice')).toBeNull()
  })

  it.each(['overschreden', 'zwaar-overschreden'] as const)('BH4: %s toont een NoticeBar met "niemand wordt geblokkeerd"', (status) => {
    const host = tier(status, status === 'overschreden' ? 27 : 32)
    const notice = host.querySelector('.notice')!
    expect(notice).not.toBeNull()
    expect(notice.textContent?.toLowerCase()).toContain('niemand wordt geblokkeerd')
    expect(host.textContent).toContain(TIER_TEXTS.statusText[status])
  })

  it('BH5: de melding is met het toetsenbord te sluiten (Escape en de sluitknop), en het overzicht blijft staan', () => {
    const host = tier('overschreden')
    const close = host.querySelector<HTMLButtonElement>('.notice button')!
    expect(close.getAttribute('aria-label')).toBe('Melding sluiten')
    expect(close.tabIndex).toBe(0)
    act(() => {
      host.querySelector('.notice')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(host.querySelector('.notice')).toBeNull()
    expect(host.textContent).toContain('Boven de staffel')
    const again = tier('zwaar-overschreden')
    act(() => again.querySelector<HTMLButtonElement>('.notice button')!.click())
    expect(again.querySelector('.notice')).toBeNull()
  })

  it.each(['binnen', 'overschreden', 'zwaar-overschreden', 'onbekend'] as const)('BH5: axe zonder fouten (%s)', async (status) => {
    document.body.innerHTML = ''
    document.documentElement.lang = 'nl'
    const host = tier(status)
    // Contrast rekent jsdom niet uit; dat bewaakt tokens.test.ts voor elke tekstkleur.
    const result = await axe.run(host, { rules: { 'color-contrast': { enabled: false } } })
    expect(result.violations.map((v) => v.id)).toEqual([])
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

describe('StorageTable', () => {
  const rows = [{ name: 'binnenzak-x', kind: 'IndexedDB', purpose: 'Doel', duration: 'Termijn', shared: 'Niet bewaard' }]
  const texts = { name: 'Naam', kind: 'Waar', purpose: 'Wat', duration: 'Hoe lang', label: 'Opslag' }
  it('toont vier kolommen zonder de tekst voor de kolom gedeeld toestel (Gezinsplan)', () => {
    const html = renderToStaticMarkup(<StorageTable rows={rows} texts={texts} />)
    expect(html.match(/<th>/g)).toHaveLength(4)
    expect(html).not.toContain('Niet bewaard')
  })
  it('toont de vijfde kolom met een kop als de app ze vraagt (#188)', () => {
    const html = renderToStaticMarkup(<StorageTable rows={rows} texts={{ ...texts, shared: 'Gedeeld toestel' }} />)
    expect(html.match(/<th>/g)).toHaveLength(5)
    expect(html).toContain('<th>Gedeeld toestel</th>')
    expect(html).toContain('<td>Niet bewaard</td>')
  })
})
