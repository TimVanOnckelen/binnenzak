import { afterEach, describe, expect, it } from 'vitest'
import { APPS } from './apps'
import { t } from './i18n'
import { Tiles } from './Tiles'
import { cleanup, render } from './test/render'

afterEach(cleanup)

// #106, shell.md §5.2, T1.
describe('Tiles', () => {
  it('toont precies één lijst met een tegel per app', () => {
    const { container } = render(<Tiles apps={APPS} />)
    expect(container.querySelectorAll('ul')).toHaveLength(1)
    expect(container.querySelectorAll('ul > li')).toHaveLength(APPS.length)
  })

  it('Gezinsplan is een link naar /gezinsplan/ met de naam als tekst, zonder nieuw tabblad', () => {
    const { container } = render(<Tiles apps={APPS} />)
    const link = container.querySelector<HTMLAnchorElement>('li[data-app="gezinsplan"] a')!
    expect(link.getAttribute('href')).toBe('/gezinsplan/')
    expect(link.textContent).toBe(t('shell.app.gezinsplan'))
    expect(link.hasAttribute('target')).toBe(false)
  })

  it('een tegel "binnenkort" is geen link, geen knop en niet focusbaar, met tekst voor schermlezers', () => {
    const { container } = render(<Tiles apps={APPS} />)
    const tile = container.querySelector('li[data-app="netwerkkaart"]')!
    expect(tile.querySelector('a, button, input, [tabindex], [href]')).toBeNull()
    expect(tile.hasAttribute('tabindex')).toBe(false)
    expect(tile.textContent).toContain(t('shell.tegel.binnenkort'))
    expect(tile.textContent).toContain(t('shell.app.netwerkkaart'))
    // De tekst is niet verborgen voor schermlezers.
    expect(tile.querySelector('[aria-hidden="true"] .tile-status, .tile-status[aria-hidden]')).toBeNull()
  })

  it('het pictogram is decoratief', () => {
    const { container } = render(<Tiles apps={APPS} />)
    for (const svg of container.querySelectorAll('svg')) {
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.getAttribute('focusable')).toBe('false')
    }
  })

  // #107 deel 3, shell.md §5.2: een geldige token zonder de app in `apps`.
  it('niet-in-abonnement: geen link, niet in de tabvolgorde, met voorleesbare tekst', () => {
    const { container } = render(<Tiles apps={APPS} status={(app) => (app.id === 'gezinsplan' ? 'niet-in-abonnement' : 'actief')} />)
    const tile = container.querySelector('li[data-app="gezinsplan"]')!
    expect(tile.querySelector('a, button, input, [tabindex], [href]')).toBeNull()
    expect(tile.hasAttribute('tabindex')).toBe(false)
    expect(tile.textContent).toBe(t('shell.app.gezinsplan') + t('shell.tegel.nietInAbonnement'))
    expect(tile.querySelector('[aria-hidden="true"] .tile-status, .tile-status[aria-hidden]')).toBeNull()
    expect(container.querySelector('a[href="/gezinsplan/"]')).toBeNull()
    // Een app die "binnenkort" is, blijft "binnenkort", wat de status ook zegt.
    expect(container.querySelector('li[data-app="netwerkkaart"]')!.textContent).toContain(t('shell.tegel.binnenkort'))
  })

  it('actief (en zonder status): de gewone link', () => {
    const { container } = render(<Tiles apps={APPS} status={() => 'actief'} />)
    expect(container.querySelector('li[data-app="gezinsplan"] a')!.getAttribute('href')).toBe('/gezinsplan/')
  })

  it('alle zichtbare tekst komt uit i18n', () => {
    const { container } = render(<Tiles apps={APPS} />)
    const verwacht = APPS.map((a) => t(a.naamKey) + (a.beschikbaar ? '' : t('shell.tegel.binnenkort'))).join('')
    expect(container.textContent).toBe(verwacht)
  })

  // #107: zonder geldige licentie of na het verlopen ervan blijft de tegel een link (de app opent in
  // alleen-lezen), en zegt de tegel dat ook.
  it('alleenLezen: de link blijft, met de uitleg in de link', () => {
    const { container } = render(<Tiles apps={APPS} alleenLezen />)
    const link = container.querySelector<HTMLAnchorElement>('li[data-app="gezinsplan"] a')!
    expect(link.getAttribute('href')).toBe('/gezinsplan/')
    expect(link.textContent).toBe(t('shell.app.gezinsplan') + t('shell.tegel.alleenLezen'))
    // Niet op een tegel die binnenkort komt of niet in het abonnement zit.
    expect(container.querySelector('li[data-app="netwerkkaart"]')!.textContent).not.toContain(t('shell.tegel.alleenLezen'))
  })
})
