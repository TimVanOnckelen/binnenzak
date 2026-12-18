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

  // #186: de tegel van het Signaleringsplan, per status (shell.md §5.2).
  describe('Signaleringsplan (#186)', () => {
    const SIGNALERINGSPLAN = APPS.find((a) => a.id === 'signaleringsplan')!
    const naam = () => t('shell.app.signaleringsplan')

    it('staat in de launcher tussen Gezinsplan en de Netwerkkaart', () => {
      const { container } = render(<Tiles apps={APPS} />)
      const ids = [...container.querySelectorAll('ul > li')].map((li) => li.getAttribute('data-app'))
      expect(ids).toEqual(['gezinsplan', 'signaleringsplan', 'netwerkkaart'])
    })

    it('actief: een link naar /signaleringsplan/ met de naam als tekst, zonder nieuw tabblad', () => {
      const { container } = render(<Tiles apps={APPS} status={() => 'actief'} />)
      const link = container.querySelector<HTMLAnchorElement>('li[data-app="signaleringsplan"] a')!
      expect(link.getAttribute('href')).toBe('/signaleringsplan/')
      expect(link.textContent).toBe(naam())
      expect(naam()).toBe('Signaleringsplan')
      expect(link.hasAttribute('target')).toBe(false)
      // Een gewone link: bereikbaar met Tab en te openen met Enter, zonder extra tabindex.
      expect(link.hasAttribute('tabindex')).toBe(false)
      link.focus()
      expect(document.activeElement).toBe(link)
    })

    it('niet-in-abonnement: geen link, niets focusbaars, naam en status voorleesbaar; Gezinsplan blijft een link', () => {
      const { container } = render(
        <Tiles apps={APPS} status={(app) => (app.id === 'signaleringsplan' ? 'niet-in-abonnement' : 'actief')} />,
      )
      const tile = container.querySelector('li[data-app="signaleringsplan"]')!
      expect(tile.querySelector('a, button, input, [tabindex], [href]')).toBeNull()
      expect(tile.hasAttribute('tabindex')).toBe(false)
      expect(tile.textContent).toBe(naam() + t('shell.tegel.nietInAbonnement'))
      // De toegankelijke naam: tekst in een listitem, niet verborgen voor schermlezers.
      expect(tile.querySelector('.tile-name, .tile-status')?.closest('[aria-hidden]')).toBeNull()
      expect(tile.querySelector('.tile-status[aria-hidden], [aria-hidden="true"] .tile-status')).toBeNull()
      expect(container.querySelector('a[href="/signaleringsplan/"]')).toBeNull()
      expect(container.querySelector('li[data-app="gezinsplan"] a')!.getAttribute('href')).toBe('/gezinsplan/')
    })

    it('binnenkort: geen link, niet focusbaar, met voorleesbare tekst', () => {
      const { container } = render(<Tiles apps={[{ ...SIGNALERINGSPLAN, beschikbaar: false }]} />)
      const tile = container.querySelector('li[data-app="signaleringsplan"]')!
      expect(tile.querySelector('a, button, input, [tabindex], [href]')).toBeNull()
      expect(tile.hasAttribute('tabindex')).toBe(false)
      expect(tile.textContent).toBe(naam() + t('shell.tegel.binnenkort'))
      expect(tile.querySelector('.tile-status[aria-hidden], [aria-hidden="true"] .tile-status')).toBeNull()
    })

    it('alleenLezen: de link blijft, met de uitleg in de link', () => {
      const { container } = render(<Tiles apps={APPS} alleenLezen />)
      const link = container.querySelector<HTMLAnchorElement>('li[data-app="signaleringsplan"] a')!
      expect(link.getAttribute('href')).toBe('/signaleringsplan/')
      expect(link.textContent).toBe(naam() + t('shell.tegel.alleenLezen'))
    })

    // De netwerktest bij het tonen staat in geenNetwerk.test.ts: dat is het enige testbestand dat
    // de namen van de netwerk-API's mag bevatten (de bronscan sluit alleen dat bestand uit).

    it('de tegel krijgt de kleur app-paars, met een decoratief pictogram', () => {
      const { container } = render(<Tiles apps={APPS} />)
      const tile = container.querySelector('li[data-app="signaleringsplan"]')!
      expect(tile.querySelector('.tile-icon')!.getAttribute('data-kleur')).toBe('app-paars')
      const svg = tile.querySelector('svg')!
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.getAttribute('focusable')).toBe('false')
    })
  })
})
