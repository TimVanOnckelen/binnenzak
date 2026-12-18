import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { BACKUP_INTERVAL_MS, type DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import { t } from './i18n'
import App from './App'
import { BACKUP_SINCE_KEY } from './backupReminder'
import { chromeWindow } from './test/fakeFiles'

/*
 * #178, B-03: de back-upherinnering van Signaleringsplan. Er staat alleen een tijdstip onder een
 * eigen sleutel in localStorage; na 7 dagen zonder bestand komt een melding met "Bewaren als
 * bestand", en een geslaagd bestand wist het tijdstip. Niet in `shared` en niet bij het voorbeeld.
 */

let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  localStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  localStorage.clear()
  vi.restoreAllMocks()
})

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const notices = () => document.querySelector('.notices')?.textContent ?? ''
const veld = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))?.control as HTMLInputElement | undefined
/** De velden van de plankop staan in een dialoog (#222): die opent hier als het veld er nog niet is. */
const input = (label: string) => {
  if (!veld(label)) act(() => host.querySelector<HTMLButtonElement>('button.plan-kop-knop')?.click())
  return veld(label) as HTMLInputElement
}
const typ = (el: HTMLInputElement, waarde: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, waarde)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })

async function render(mode: DevicePolicy['mode']) {
  const policy: DevicePolicy = { mode, idleTimeoutMs: 15 * 60_000, source: mode === 'shared' ? 'organisatie-config' : 'default' }
  const fake = chromeWindow()
  root = createRoot(host)
  await act(async () => root!.render(<App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: fake.window }), indexedDB: null }} />))
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
  return fake
}

describe('back-upherinnering (B-03)', () => {
  it('een wijziging zet alleen een tijdstip; na 7 dagen een melding, en een bestand wist het', async () => {
    await render('personal')
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    typ(input(t('editor.voornaam')), 'Kim')
    const since = Number(localStorage.getItem(BACKUP_SINCE_KEY))
    expect(since).toBeGreaterThan(0)
    // Alleen die ene sleutel met een getal: geen inhoud, geen naam, geen id.
    expect(Object.keys(localStorage)).toEqual([BACKUP_SINCE_KEY])
    expect(localStorage.getItem(BACKUP_SINCE_KEY)).toMatch(/^\d+$/)
    expect(notices()).not.toContain(t('app.backupHerinnering'))

    // 8 dagen later: een volgende wijziging laat de herinnering opnieuw rekenen.
    vi.spyOn(Date, 'now').mockReturnValue(since + BACKUP_INTERVAL_MS + 24 * 3_600_000)
    typ(input(t('editor.voornaam')), 'Kima')
    await vi.waitFor(() => expect(notices()).toContain(t('app.backupHerinnering')))
    const actie = [...document.querySelectorAll('.notices button')].find((b) => b.textContent?.trim() === t('app.bewarenAlsBestand')) as HTMLButtonElement
    expect(actie).toBeTruthy()
    await act(async () => actie.click())
    await vi.waitFor(() => expect(notices()).toContain(t('app.bewaard')))
    expect(localStorage.getItem(BACKUP_SINCE_KEY)).toBeNull()
    expect(notices()).not.toContain(t('app.backupHerinnering'))
  })

  it('niet in shared en niet bij het voorbeeld: niets in localStorage', async () => {
    await render('shared')
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    typ(input(t('editor.voornaam')), 'Kim')
    expect(localStorage.length).toBe(0)
    act(() => root!.unmount())
    root = undefined

    await render('personal')
    await act(async () => button(t('start.voorbeeld'))!.click())
    typ(input(t('editor.voornaam')), 'Kim')
    expect(localStorage.length).toBe(0)
  })
})
