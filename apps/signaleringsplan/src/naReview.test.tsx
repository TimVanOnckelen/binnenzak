import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { CURRENT_KEY, createFileConnector, createMemoryConnector, type FileConnector, type LocalStore } from '@binnenzak/connectors'
import { fixture } from '../../../packages/core/src/testkit'
import { APP_ID } from './format/signaleringsplan'
import { t } from './i18n'
import App from './App'
import { createPlanSession } from './usePlan'
import { chromeWindow, safariWindow } from './test/fakeFiles'

/*
 * #177, na de review van PR #205:
 * 1. In de modus `shared` maakt de app geen download (ADR-0007, spec §5.4): de waarschuwing over de
 *    map Downloads komt pas met #188. Alleen de File System Access API, die rechtstreeks naar een
 *    gekozen bestand schrijft, mag er blijven.
 * 2. Een net geopend, ongewijzigd bestand is geen "niet-bewaard werk".
 * 3. Een nieuw of geopend plan dat niet lokaal bewaard wordt (conflict, onleesbaar), krijgt telkens
 *    opnieuw een duidelijke melding.
 */

let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  vi.stubGlobal('confirm', vi.fn(() => true))
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const policyOf = (mode: DevicePolicy['mode']): DevicePolicy => ({
  mode,
  idleTimeoutMs: 15 * 60_000,
  source: mode === 'shared' ? 'organisatie-config' : 'default',
})

async function render(mode: DevicePolicy['mode'], services: { store: LocalStore; files: FileConnector }) {
  root = createRoot(host)
  await act(async () => root!.render(<App policy={policyOf(mode)} services={services} />))
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const click = async (text: string) => {
  const b = button(text)
  expect(b, text).toBeTruthy()
  await act(async () => b!.click())
}
const meldingen = () => document.querySelector('.notices')?.textContent ?? ''
const TEXTS = { fasen: [{ naam: 'Groen', omschrijving: 'Rustig' }] }

/** Vraagt de app een bevestiging vóór het sluiten van het tabblad? */
function asksBeforeUnload(): boolean {
  const e = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(e)
  return e.defaultPrevented
}

describe('downloads in de modus shared (ADR-0007, spec §5.4, tot #188)', () => {
  it('Safari en Firefox (terugval met <a download>): geen knoppen om als bestand te bewaren', async () => {
    const fake = safariWindow()
    await render('shared', { store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.leeg.titel'))
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    expect(button(t('app.bewarenAlsBestand'))).toBeUndefined()
    expect(button(t('app.bewarenVersleuteld'))).toBeUndefined()
    // Ook na het openen van een bestand (upload mag: dat schrijft niets in Downloads).
    fake.choose(fixture('signaleringsplan/geldig/volledig.binnenzak').text)
    await click(t('app.openen'))
    await vi.waitFor(() => expect(host.textContent).toContain(t('app.fasen', { n: 3 })))
    expect(button(t('app.bewarenAlsBestand'))).toBeUndefined()
    expect(button(t('app.bewarenVersleuteld'))).toBeUndefined()
    expect(fake.downloads).toHaveLength(0)
  })

  it('Chrome en Edge (File System Access API, een gekozen bestand): de knoppen blijven', async () => {
    const fake = chromeWindow()
    await render('shared', { store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.leeg.titel'))
    await vi.waitFor(() => expect(button(t('app.bewarenAlsBestand'))).toBeTruthy())
    expect(button(t('app.bewarenVersleuteld'))).toBeTruthy()
    await click(t('app.bewarenAlsBestand'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('app.bewaard')))
    expect(fake.text()).toContain('"app"')
  })

  it('tegenproef in personal: met de terugval blijven de knoppen (de download is daar toegestaan)', async () => {
    const fake = safariWindow()
    await render('personal', { store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.leeg.titel'))
    await vi.waitFor(() => expect(button(t('app.bewarenAlsBestand'))).toBeTruthy())
    expect(button(t('app.bewarenVersleuteld'))).toBeTruthy()
  })

  it('de sessie zelf weigert een download als downloads niet mogen (vangnet onder de UI)', async () => {
    const fake = safariWindow()
    const s = createPlanSession({ store: createMemoryConnector(), files: createFileConnector({ window: fake.window }), newPlanTexts: TEXTS, allowDownloads: false })
    expect(s.canSaveToFile()).toBe(false)
    s.newPlan()
    await expect(s.saveToFile()).rejects.toThrow()
    await expect(s.saveToFile({ passphrase: 'vier losse woorden hier' })).rejects.toThrow()
    await expect(s.writeEncryptedFile('x')).rejects.toThrow()
    expect(fake.downloads).toHaveLength(0)
  })

  it('de sessie met de File System Access API mag wel bewaren, ook zonder downloads', () => {
    const native = createPlanSession({ store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }), newPlanTexts: TEXTS, allowDownloads: false })
    expect(native.canSaveToFile()).toBe(true)
    const standaard = createPlanSession({ store: createMemoryConnector(), files: createFileConnector({ window: safariWindow().window }), newPlanTexts: TEXTS })
    expect(standaard.canSaveToFile()).toBe(true)
  })
})

describe('niet-bewaard werk (vraag vóór sluiten in shared)', () => {
  it('een net geopend, ongewijzigd bestand vraagt niets', async () => {
    const fake = chromeWindow()
    await render('shared', { store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    fake.choose(fixture('signaleringsplan/geldig/volledig.binnenzak').text)
    await click(t('app.openen'))
    await vi.waitFor(() => expect(host.textContent).toContain(t('app.fasen', { n: 3 })))
    expect(asksBeforeUnload()).toBe(false)
  })

  it('tegenproef: een nieuw, nog nooit bewaard plan vraagt wel een bevestiging', async () => {
    await render('shared', { store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }) })
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.leeg.titel'))
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    expect(asksBeforeUnload()).toBe(true)
  })
})

describe('geen lokale bewaring meer na een conflict of een onleesbaar plan', () => {
  it('conflict: een volgend nieuw plan en een geopend bestand geven opnieuw de melding', async () => {
    const store = createMemoryConnector()
    const fake = safariWindow()
    const files = createFileConnector({ window: fake.window })
    await render('personal', { store, files })
    // Een "ander tabblad" bewaart intussen zijn eigen plan.
    const ander = createPlanSession({ store, files, newPlanTexts: TEXTS })
    ander.newPlan()
    await ander.flush()
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.leeg.titel'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('opslag.conflict')))
    // De gebruiker sluit de melding; het volgende plan wordt ook niet bewaard en dat moet ze weten.
    const sluit = () => document.querySelector<HTMLButtonElement>('.notices .notice button')
    while (meldingen().includes(t('opslag.conflict')) && sluit()) await act(async () => sluit()!.click())
    expect(meldingen()).not.toContain(t('opslag.conflict'))
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.leeg.titel'))
    // Er staat al een plan: de bevestiging komt nu als dialoog (ConfirmDialog) in plaats van window.confirm.
    await click(t('app.vervangDoorgaan'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('opslag.conflict')))

    while (meldingen().includes(t('opslag.conflict')) && sluit()) await act(async () => sluit()!.click())
    fake.choose(fixture('signaleringsplan/geldig/volledig.binnenzak').text)
    await click(t('app.openen'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('opslag.conflict')))
  })

  it('onleesbaar: een nieuw plan en een geopend bestand geven opnieuw de melding', async () => {
    const store = createMemoryConnector()
    // Een bewaard plan dat niet te lezen is.
    await store.save('{kapot', { id: 'kapot', name: APP_ID })
    await store.setMeta({ [CURRENT_KEY]: 'kapot' })
    const fake = safariWindow()
    await render('personal', { store, files: createFileConnector({ window: fake.window }) })
    await vi.waitFor(() => expect(meldingen()).toContain(t('opslag.onleesbaar')))
    const sluit = () => document.querySelector<HTMLButtonElement>('.notices .notice button')
    while (meldingen().includes(t('opslag.onleesbaar')) && sluit()) await act(async () => sluit()!.click())
    expect(meldingen()).not.toContain(t('opslag.onleesbaar'))

    await click(t('app.nieuwPlan'))

    await click(t('sjabloon.leeg.titel'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('opslag.onleesbaar')))
    while (meldingen().includes(t('opslag.onleesbaar')) && sluit()) await act(async () => sluit()!.click())

    fake.choose(fixture('signaleringsplan/geldig/volledig.binnenzak').text)
    await click(t('app.openen'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('opslag.onleesbaar')))
    // Het onleesbare record is niet vervangen.
    expect((await store.open({ connector: 'indexeddb', id: 'kapot', name: APP_ID, etag: '' })).text).toBe('{kapot')
  })
})
