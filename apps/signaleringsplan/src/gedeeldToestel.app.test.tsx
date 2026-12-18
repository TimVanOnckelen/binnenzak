import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy, SessionChannel } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector, type FileConnector, type LocalStore } from '@binnenzak/connectors'
import { watchIndexedDb } from '../../../packages/core/src/testkit'
import { t } from './i18n'
import type { AppServices, SessionStart } from './App'
import { createPlanSession, ENCRYPTED_FILE_NAME, FILE_NAME } from './usePlan'
import { storeFor } from './storage'
import { safariWindow } from './test/fakeFiles'
import { M, metMarkeringen, TEXTS } from './test/markeerplan'

/*
 * #188: de modus `shared` in de app (ADR-0007 punt 3, B-01, B-46, spec §5.4 en §11.4 test 13).
 * Fictieve gegevens; de markeernaam `Robinmarker` mag nooit in een voorgestelde bestandsnaam staan.
 */

const ZIN = 'vier losse woorden hier'
let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  vi.resetModules()
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

const policyOf = (mode: DevicePolicy['mode'], idleTimeoutMs = 15 * 60_000): DevicePolicy => ({
  mode,
  idleTimeoutMs,
  source: mode === 'shared' ? 'organisatie-config' : 'default',
})

/** Een nep-sessiekanaal: wat de app post, en een bericht van "een ander tabblad" afleveren. */
function fakeChannels() {
  const posted: unknown[] = []
  const open: SessionChannel[] = []
  const openChannel = () => {
    const ch: SessionChannel = { onmessage: null, postMessage: (m) => posted.push(m), close: () => {} }
    open.push(ch)
    return ch
  }
  const deliver = (data: unknown) => {
    for (const ch of open) ch.onmessage?.({ data } as MessageEvent)
  }
  return { posted, openChannel, deliver }
}

async function render(mode: DevicePolicy['mode'], services: AppServices, opts: { start?: SessionStart; idleTimeoutMs?: number } = {}) {
  const { default: App } = await import('./App')
  root = createRoot(host)
  await act(async () => root!.render(<App policy={policyOf(mode, opts.idleTimeoutMs)} services={services} start={opts.start} />))
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
}

const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const inDialog = (text: string) =>
  [...document.querySelectorAll('dialog[role="alertdialog"] button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined
const click = async (el: HTMLElement | undefined, label = '') => {
  expect(el, label).toBeTruthy()
  await act(async () => el!.click())
}
const meldingen = () => document.querySelector('.notices')?.textContent ?? ''
const alertDialog = () => document.querySelector<HTMLDialogElement>('dialog.confirm-dialog')
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

/** Een lokaal "geopend" plan met markeerteksten, zoals na openen in dit tabblad. */
async function planMetMarkering(store: LocalStore, files: FileConnector) {
  const maker = createPlanSession({ store, files, newPlanTexts: TEXTS })
  const doc = maker.newPlan()
  maker.update(metMarkeringen(doc.plan))
  await maker.flush()
}

async function newPlan() {
  await click(button(t('app.nieuwPlan')), 'nieuw plan')
  await click(button(t('sjabloon.leeg.titel')), 'leeg plan')
  await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
}

describe('test 13 van §11.4: downloads in de modus shared', () => {
  it('.binnenzak onversleuteld: eerst de waarschuwing, Annuleren maakt geen bestand, de naam is neutraal', async () => {
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    const store = createMemoryConnector()
    await planMetMarkering(store, files)
    await render('shared', { store, files })
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe(M.voornaam))

    await click(button(t('app.bewarenAlsBestand')))
    const dlg = alertDialog()!
    expect(dlg).toBeTruthy()
    expect(document.getElementById(dlg.getAttribute('aria-labelledby')!)?.textContent).toBe(t('download.sharedTitel'))
    // Alleen de waarschuwing: dit plan komt niet uit een versleuteld bestand.
    expect(document.getElementById(dlg.getAttribute('aria-describedby')!)?.textContent).toBe(t('download.sharedTekst'))
    // De veilige keuze heeft de focus (ConfirmDialog).
    expect(document.activeElement?.textContent).toBe(t('editor.annuleren'))
    await click(inDialog(t('editor.annuleren')))
    expect(alertDialog()).toBeNull()
    expect(fake.downloads).toHaveLength(0)

    await click(button(t('app.bewarenAlsBestand')))
    await click(inDialog(t('download.tochDownloaden')))
    await vi.waitFor(() => expect(fake.downloads).toHaveLength(1))
    expect(fake.downloads[0]!.name).toBe(FILE_NAME)
    expect(fake.downloads[0]!.name).not.toContain('Robinmarker')
    await vi.waitFor(() => expect(meldingen()).toContain(t('app.bewaardDownloads')))

    // De keuze wordt niet onthouden: de volgende keer opnieuw de waarschuwing.
    await click(button(t('app.bewarenAlsBestand')))
    expect(alertDialog()).not.toBeNull()
    await click(inDialog(t('editor.annuleren')))
    expect(fake.downloads).toHaveLength(1)
  })

  it('.binnenzak versleuteld: de waarschuwing komt vóór de wachtwoordzin, Annuleren opent geen dialoog voor de zin', async () => {
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    const store = createMemoryConnector()
    await planMetMarkering(store, files)
    await render('shared', { store, files })
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())

    await click(button(t('app.bewarenVersleuteld')))
    expect(alertDialog()).not.toBeNull()
    expect(document.querySelector('dialog input[type="password"]')).toBeNull()
    await click(inDialog(t('editor.annuleren')))
    expect(document.querySelector('dialog input[type="password"]')).toBeNull()
    expect(fake.downloads).toHaveLength(0)

    await click(button(t('app.bewarenVersleuteld')))
    await click(inDialog(t('download.tochDownloaden')))
    await vi.waitFor(() => expect(document.querySelector('dialog input[type="password"]')).not.toBeNull())
    for (const input of document.querySelectorAll<HTMLInputElement>('dialog input[type="password"]')) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, ZIN)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    await act(async () => document.querySelector<HTMLFormElement>('dialog form')!.requestSubmit())
    await vi.waitFor(() => expect(button(t('versleuteling.passphraseSave'))).toBeTruthy(), { timeout: 20_000 })
    await click(button(t('versleuteling.passphraseSave')))
    await vi.waitFor(() => expect(fake.downloads).toHaveLength(1))
    expect(fake.downloads[0]!.name).toBe(ENCRYPTED_FILE_NAME)
    expect(fake.downloads[0]!.name).not.toContain('Robinmarker')
  }, 30_000)

  it('PDF en Word: eerst de waarschuwing, Annuleren maakt geen bestand; de PDF krijgt de neutrale naam', async () => {
    const files = createFileConnector({ window: safariWindow().window })
    const store = createMemoryConnector()
    await planMetMarkering(store, files)
    URL.createObjectURL = () => 'blob:test'
    URL.revokeObjectURL = () => {}
    const namen: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      namen.push(this.download)
    })
    await render('shared', { store, files })
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())

    await click(button(t('app.pdf')))
    await click(button(t('pdf.maken')))
    expect(alertDialog()?.textContent).toContain(t('download.sharedTekst'))
    await click(inDialog(t('editor.annuleren')))
    expect(namen).toEqual([])
    await click(button(t('pdf.maken')))
    await click(inDialog(t('download.tochDownloaden')))
    expect(namen).toEqual(['signaleringsplan.pdf'])

    await click(button(t('app.afdrukken')))
    await click(button(t('docx.knop')))
    expect(alertDialog()?.textContent).toContain(t('download.sharedTekst'))
    await click(inDialog(t('editor.annuleren')))
    await settle()
    expect(namen).toEqual(['signaleringsplan.pdf'])
    for (const n of namen) expect(n).not.toContain('Robinmarker')
  }, 30_000)

  it('een plan uit een versleuteld bestand: één venster met beide teksten, daarna één download', async () => {
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    const maker = createPlanSession({ store: createMemoryConnector(), files, newPlanTexts: TEXTS })
    const doc = maker.newPlan()
    maker.update(metMarkeringen(doc.plan))
    await maker.saveToFile({ passphrase: ZIN })
    const versleuteld = await fake.downloads[0]!.blob.text()
    const store = createMemoryConnector()
    const opener = createPlanSession({ store, files, newPlanTexts: TEXTS })
    fake.choose(versleuteld)
    await opener.openFile()
    await opener.openWithPassphrase(ZIN)
    await opener.flush()

    await render('shared', { store, files })
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    const n = fake.downloads.length
    await click(button(t('app.bewarenAlsBestand')))
    expect(document.querySelectorAll('dialog[open]')).toHaveLength(1)
    const beschrijving = document.getElementById(alertDialog()!.getAttribute('aria-describedby')!)?.textContent ?? ''
    expect(beschrijving).toContain(t('versleuteling.passphraseSavePlainConfirm'))
    expect(beschrijving).toContain(t('download.sharedTekst'))
    // Niet de dialoog "opnieuw versleutelen": dat zou een tweede venster na het eerste zijn.
    expect(document.body.textContent).not.toContain(t('versleuteling.passphraseReopened'))
    await click(inDialog(t('editor.annuleren')))
    expect(fake.downloads).toHaveLength(n)

    await click(button(t('app.bewarenAlsBestand')))
    await click(inDialog(t('download.tochDownloaden')))
    await vi.waitFor(() => expect(fake.downloads).toHaveLength(n + 1))
    expect(fake.downloads[n]!.name).toBe(FILE_NAME)
    // Na de download geen tweede venster.
    expect(alertDialog()).toBeNull()
  }, 30_000)

  it('in personal verschijnt de waarschuwing niet', async () => {
    const fake = safariWindow()
    await render('personal', { store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    await newPlan()
    await click(button(t('app.bewarenAlsBestand')))
    await vi.waitFor(() => expect(fake.downloads).toHaveLength(1))
    expect(alertDialog()).toBeNull()
    expect(document.body.textContent).not.toContain(t('download.sharedTekst'))
  })
})

describe('niets bewaard in de modus shared', () => {
  it('met een geopend plan, na bewerken en na sluiten: geen indexedDB.open en geen setItem', async () => {
    const watched = watchIndexedDb()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await render('shared', { files: createFileConnector({ window: safariWindow().window }) })
    await newPlan()
    await act(async () => host.querySelector<HTMLButtonElement>('button.plan-kop-knop')!.click())
    const voornaam = [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(t('editor.voornaam')))?.control as HTMLInputElement | undefined
    expect(voornaam).toBeTruthy()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(voornaam, 'Fictief')
      voornaam!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
    // Het technische overzicht openen en sluiten schrijft ook niets.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false }
    await click(button(t('info.openen')))
    expect(document.querySelector('dialog.info h1')?.textContent).toBe(t('info.titel'))
    await click(document.querySelector<HTMLButtonElement>(`button[aria-label="${t('info.sluiten')}"]`) ?? undefined, 'sluitknop')
    await click(button(t('app.sluiten')))
    await settle()
    expect(watched.opened).toEqual([])
    expect(await watched.factory.databases()).toEqual([])
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it('een wissel van weergave in de sessie van shared schrijft niets (spec §11.4 test 13)', async () => {
    const watched = watchIndexedDb()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const s = createPlanSession({ store: storeFor('shared'), files: createFileConnector({ window: safariWindow().window }), newPlanTexts: TEXTS })
    const doc = s.newPlan()
    s.update({ ...doc.plan, view: 'leesversie' }, { soort: 'weergave' })
    s.update({ ...s.snapshot().doc!.plan, view: 'bord' }, { soort: 'weergave' })
    await s.close()
    expect(watched.opened).toEqual([])
    expect(setItem).not.toHaveBeenCalled()
  })
})

describe('inactiviteit (ADR-0007, B-46)', () => {
  it('na T−60 s de waarschuwing, "Ik werk verder" zet de timer terug, na T is het plan weg en wist dit tabblad zonder bericht', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    watchIndexedDb()
    const channels = fakeChannels()
    const navigate = vi.fn()
    await render('shared', { files: createFileConnector({ window: safariWindow().window }), navigate, openChannel: channels.openChannel })
    await newPlan()
    const idle = () => document.querySelector<HTMLDialogElement>('dialog.idle-warning')
    expect(idle()?.hasAttribute('open')).toBe(false)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(13 * 60_000 + 50_000)
    })
    expect(idle()?.hasAttribute('open')).toBe(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(idle()?.hasAttribute('open')).toBe(true)
    expect(idle()?.textContent).toContain(t('idle.waarschuwing'))
    await click(button(t('idle.verder')))
    expect(idle()?.hasAttribute('open')).toBe(false)

    // De timer is teruggezet: 13 minuten later nog niets.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(13 * 60_000)
    })
    expect(host.querySelector('#plan-titel')).not.toBeNull()
    expect(idle()?.hasAttribute('open')).toBe(false)

    // Nu niets meer doen: waarschuwing en daarna wissen.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60_000 + 30_000)
    })
    expect(host.querySelector('#plan-titel')).toBeNull()
    expect(host.textContent).toContain(t('sessie.bezig'))
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('./?sessie=tabblad'))
    // Inactiviteit wist alleen dit tabblad: geen bericht naar de andere tabbladen (B-46).
    expect(channels.posted).toEqual([])
  })

  it('activiteit in een ander tabblad komt hier niet binnen: alleen eigen events verlengen', async () => {
    // Het kanaal draagt alleen "beeindigd" en "gedeeld"; een ander bericht doet niets.
    const channels = fakeChannels()
    const navigate = vi.fn()
    await render('shared', { files: createFileConnector({ window: safariWindow().window }), navigate, openChannel: channels.openChannel })
    await newPlan()
    await act(async () => channels.deliver({ type: 'activiteit' }))
    await act(async () => channels.deliver({ type: 'beeindigd', extra: 1 }))
    expect(host.querySelector('#plan-titel')).not.toBeNull()
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('afmelden en wissen', () => {
  it('eerst een bevestiging; daarna is het plan weg en gaat "beeindigd" naar de andere tabbladen', async () => {
    watchIndexedDb()
    const channels = fakeChannels()
    const navigate = vi.fn()
    await render('shared', { files: createFileConnector({ window: safariWindow().window }), navigate, openChannel: channels.openChannel })
    await newPlan()
    await click(button(t('sessie.afmelden')))
    const dlg = alertDialog()!
    // Een nieuw, nog niet als bestand bewaard plan: de tekst zegt dat het verloren gaat.
    expect(document.getElementById(dlg.getAttribute('aria-describedby')!)?.textContent).toBe(t('sessie.afmeldenBevestigNietBewaard'))
    await click(inDialog(t('editor.annuleren')))
    expect(host.querySelector('#plan-titel')).not.toBeNull()
    expect(channels.posted).toEqual([])

    await click(button(t('sessie.afmelden')))
    await click(inDialog(t('sessie.afmelden')))
    expect(host.querySelector('#plan-titel')).toBeNull()
    expect(host.textContent).toContain(t('sessie.bezig'))
    expect(channels.posted).toEqual([{ type: 'beeindigd' }])
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('./?sessie=beeindigd'))
  })

  it('Afmelden staat in de app-balk, naast het opslaglabel, en niet alleen in het menu Bestand', async () => {
    await render('shared', { files: createFileConnector({ window: safariWindow().window }), navigate: vi.fn(), openChannel: fakeChannels().openChannel })
    await newPlan()
    const kop = host.querySelector('header')!
    const knop = [...kop.querySelectorAll('button')].find((b) => b.textContent === t('sessie.afmelden') && !b.closest('.menu-paneel'))
    expect(knop).toBeTruthy()
    expect(kop.textContent).toContain(t('opslag.tabblad'))
  })

  it('zonder niet-bewaard werk de gewone bevestiging', async () => {
    await render('shared', { files: createFileConnector({ window: safariWindow().window }), navigate: vi.fn(), openChannel: fakeChannels().openChannel })
    await click(button(t('sessie.afmelden')))
    expect(document.getElementById(alertDialog()!.getAttribute('aria-describedby')!)?.textContent).toBe(t('sessie.afmeldenBevestig'))
  })

  it('een bericht "beeindigd" van een ander tabblad wist dit tabblad zonder vraag en zonder het opnieuw uit te zenden', async () => {
    watchIndexedDb()
    const channels = fakeChannels()
    const navigate = vi.fn()
    await render('shared', { files: createFileConnector({ window: safariWindow().window }), navigate, openChannel: channels.openChannel })
    await newPlan()
    await act(async () => channels.deliver({ type: 'beeindigd' }))
    expect(host.querySelector('#plan-titel')).toBeNull()
    expect(alertDialog()).toBeNull()
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('./?sessie=beeindigd'))
    expect(channels.posted).toEqual([])
  })

  it('in personal: geen knop om af te melden en geen luisteraar op het kanaal', async () => {
    const channels = fakeChannels()
    const navigate = vi.fn()
    await render('personal', { store: createMemoryConnector(), files: createFileConnector({ window: safariWindow().window }), navigate, openChannel: channels.openChannel })
    expect(button(t('sessie.afmelden'))).toBeUndefined()
    await act(async () => channels.deliver({ type: 'beeindigd' }))
    expect(navigate).not.toHaveBeenCalled()
    expect(button(t('app.nieuwPlan'))).toBeTruthy()
  })
})

describe('na het herladen (startscherm met melding)', () => {
  it.each([
    ['afgemeld', 'sessie.afgemeld'],
    ['tabblad', 'sessie.tabblad'],
    ['gedeeld', 'sessie.gedeeld'],
  ] as const)('reden %s: het startscherm met de vaste melding', async (endReason, key) => {
    await render('shared', { files: createFileConnector({ window: safariWindow().window }) }, { start: { endReason, wipeIncomplete: false } })
    expect(host.querySelector('#start-title')).not.toBeNull()
    expect(meldingen()).toContain(t(key))
    expect(meldingen()).not.toContain(t('sessie.wisOnvolledig'))
  })

  it('een mislukte wis bij de start geeft er een foutmelding bij', async () => {
    await render('shared', { files: createFileConnector({ window: safariWindow().window }) }, { start: { endReason: 'afgemeld', wipeIncomplete: true } })
    expect(meldingen()).toContain(t('sessie.afgemeld'))
    expect(meldingen()).toContain(t('sessie.wisOnvolledig'))
  })
})
