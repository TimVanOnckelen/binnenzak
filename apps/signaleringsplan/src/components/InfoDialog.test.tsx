import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { NoticeProvider } from '@binnenzak/ui'
import { t } from '../i18n'
import { InfoDialog, type InfoDialogProps } from './InfoDialog'
import { inventoryNames, signaleringsplanStorage } from './infoStorage'

/*
 * #188: het technische overzicht. Elke rij van de inventaris staat in de tabel, de knop onderaan
 * verschilt per modus, alles is met het toetsenbord bedienbaar en axe vindt geen schendingen.
 */

let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // jsdom kent <dialog>.showModal en close niet.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false }
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
})

function toon(props: Partial<InfoDialogProps> = {}) {
  const all: InfoDialogProps = {
    open: true,
    shared: false,
    idleMinutes: 15,
    onClose: vi.fn(),
    onLogout: vi.fn(),
    onWipeAll: vi.fn(),
    ...props,
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <NoticeProvider regionLabel={t('app.meldingen')}>
        <InfoDialog {...all} />
      </NoticeProvider>,
    ),
  )
  return all
}

const knop = (tekst: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === tekst)

describe('InfoDialog', () => {
  it('toont elke database en sleutel uit de inventaris, met waar, doel, termijn en de kolom gedeeld toestel', () => {
    toon()
    const cellen = [...host.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
    const namen = cellen.map((c) => c[0])
    expect(namen).toEqual(inventoryNames(signaleringsplanStorage()))
    for (const c of cellen) {
      expect(c).toHaveLength(5)
      for (const cel of c) expect(cel?.length).toBeGreaterThan(0)
    }
    expect([...host.querySelectorAll('th')].map((th) => th.textContent)).toContain(t('info.kolomGedeeld'))
    expect(host.querySelector('h1')?.textContent).toBe(t('info.titel'))
  })

  it('heeft rijen voor het licentiebewijs (localStorage) en de gedeeld-vlag (sessionStorage), zonder inhoud of token', () => {
    toon()
    const rij = (naam: string) => [...host.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent ?? '')).find((c) => c[0] === naam)
    const token = rij('binnenzak_license_token')
    expect(token?.[1]).toBe(t('info.localStorage'))
    for (const cel of token!) expect(cel.length).toBeGreaterThan(3)
    expect(rij('binnenzak_device_shared')?.[1]).toBe(t('info.sessionStorage'))
    expect(host.textContent).not.toContain('@')
    expect(host.textContent).not.toMatch(/eyJ[\w-]+\./)
  })

  it('de rij van het licentiebewijs toont de juiste teksten voor doel, duur en gedeeld toestel (alleen in het geheugen van dit tabblad), in beide modi', () => {
    const cellen = (shared: boolean) => {
      toon({ shared })
      const c = [...host.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent ?? '')).find((r) => r[0] === 'binnenzak_license_token')!
      act(() => root?.unmount())
      root = undefined
      host.remove()
      return c
    }
    expect(t('licentie.cookieGedeeld')).toMatch(/geheugen van dit tabblad/)
    for (const shared of [true, false]) {
      const c = cellen(shared)
      expect(c[2]).toBe(t('licentie.cookieDoel'))
      expect(c[3]).toBe(t('licentie.cookieDuur'))
      expect(c[4]).toBe(t('licentie.cookieGedeeld'))
    }
  })

  it('personal: de knop "Alles wissen op dit toestel", geen afmelden', () => {
    const p = toon()
    expect(knop(t('sessie.afmelden'))).toBeUndefined()
    act(() => knop(t('info.allesWissen'))!.click())
    expect(p.onWipeAll).toHaveBeenCalledTimes(1)
    expect(p.onLogout).not.toHaveBeenCalled()
    expect(host.textContent).not.toContain(t('info.gedeeld', { minuten: 15 }))
  })

  it('shared: de knop "Afmelden en wissen" en de uitleg met de termijn', () => {
    const p = toon({ shared: true, idleMinutes: 10 })
    expect(knop(t('info.allesWissen'))).toBeUndefined()
    act(() => knop(t('sessie.afmelden'))!.click())
    expect(p.onLogout).toHaveBeenCalledTimes(1)
    expect(p.onWipeAll).not.toHaveBeenCalled()
    expect(host.textContent).toContain(t('info.gedeeld', { minuten: 10 }))
  })

  it('met het toetsenbord: alles zijn echte knoppen met een naam, en de sluitknop sluit', () => {
    const p = toon({ shared: true })
    for (const b of host.querySelectorAll('button')) {
      expect(b.getAttribute('type')).toBe('button')
      expect((b.textContent?.trim() || b.getAttribute('aria-label') || '').length).toBeGreaterThan(0)
      expect(b.tabIndex).toBe(0)
    }
    const sluit = host.querySelector<HTMLButtonElement>(`button[aria-label="${t('info.sluiten')}"]`)!
    act(() => sluit.click())
    expect(p.onClose).toHaveBeenCalled()
  })

  it('axe vindt geen schendingen, in beide modi', async () => {
    for (const shared of [false, true]) {
      toon({ shared })
      const result = await axe.run(host, { rules: { 'color-contrast': { enabled: false } } })
      expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
      act(() => root?.unmount())
      root = undefined
      host.remove()
    }
  })
})
