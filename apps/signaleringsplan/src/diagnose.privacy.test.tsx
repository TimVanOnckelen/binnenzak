import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MAX_REPORT_BYTES, clearRecordedErrors, logError, logErrorCode, recentErrors, type DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import { fixture } from '../../../packages/core/src/testkit'
import { buildDiagnose } from './diagnose'
import { commentsOf } from './collab'
import { t } from './i18n'
import App from './App'
import { ALLE_MARKERINGEN, M, metMarkeringen, testSession } from './test/markeerplan'
import { chromeWindow, safariWindow } from './test/fakeFiles'

/*
 * #178, acceptatiecriterium 5 (B-16, ADR-0001, spec §5.1 en §11.4 punt 3), naar het model van
 * apps/gezinsplan/src/diagnose.privacy.test.tsx: met een volledig plan open, met opmerkingen en
 * geschiedenis, en fouten die dat plan in naam, boodschap, code en eigenschappen dragen, bevat
 * het rapport geen enkele string uit het plan of de meta, en geen veldnaam uit het plan.
 */

/** Alle stringwaarden (en sleutels) in een waarde, recursief. */
function walk(value: unknown, strings: Set<string>, keys: Set<string>, seen = new Set<unknown>()) {
  if (typeof value === 'string') strings.add(value)
  else if (value && typeof value === 'object' && !seen.has(value)) {
    seen.add(value)
    for (const [k, v] of Object.entries(value)) {
      if (!Array.isArray(value)) keys.add(k)
      walk(v, strings, keys, seen)
    }
  }
}

/** Vaste koppen van het rapport; alleen woorden hieruit mogen samenvallen met een veldnaam. */
const TOEGELATEN_KOPPEN = ['Signaleringsplan diagnose (zonder inhoud)', 'Gemaakt', 'App', 'Browser', 'Besturingssysteem', 'Connector', 'Licentie', 'Toestelmodus', 'Passkey-PRF', 'File System Access', 'Laatste fouten']

beforeEach(() => {
  clearRecordedErrors()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('diagnoserapport bevat niets uit het plan (B-16)', () => {
  it('geen waarde en geen veldnaam van een gevuld plan, ook niet via fouten', async () => {
    const ts = testSession(createFileConnector({ window: safariWindow().window }))
    ts.session.newPlan()
    ts.session.setAuthor(M.auteur)
    ts.session.update(metMarkeringen(ts.session.snapshot().doc!.plan))
    const plan = ts.session.snapshot().doc!.plan
    ts.session.addComment(plan.contacten[0]!.id, `${M.opmerking}: bel ${M.contactNaam} op ${M.telefoon}`)
    ts.session.resolveComment(commentsOf(ts.session.snapshot().doc!.meta)[0]!.id, true)
    const doc = ts.session.snapshot().doc!

    // Fouten met het plan in naam, boodschap, code, stack en eigenschappen.
    const metPlan = Object.assign(new Error(JSON.stringify(doc.plan)), { name: M.contactNaam, code: M.voornaam, plan: doc.plan, stack: `Error: ${M.voornaam}\n  at ${M.telefoon}` })
    logError('Bewaren als bestand mislukt', metPlan)
    logError('Openen mislukt', new Error(JSON.stringify(doc.meta)))
    logError('Lokaal bewaren mislukt', { name: plan.fasen[0]!.naam, message: M.item })
    logErrorCode('Passkey mislukt', M.achternaam)
    logErrorCode('Starten mislukt', 'voornaam')
    logErrorCode('Openen mislukt', 'docx-ongeldig')
    expect(recentErrors().length).toBeGreaterThanOrEqual(6)

    const report = buildDiagnose({
      version: '0.0.0',
      build: 'abcdef1',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0.0.0 Safari/537.36',
      connector: 'indexeddb',
      license: { kind: 'gratis' },
      deviceMode: 'personal',
      prf: null,
      fileSystemAccess: false,
      errors: recentErrors(),
      now: new Date('2026-12-18T10:00:00Z'),
    })
    expect(report.split('\n')[0]).toBe('Signaleringsplan diagnose (zonder inhoud)')
    expect(new TextEncoder().encode(report).length).toBeLessThan(MAX_REPORT_BYTES)
    // Een bekende code van §8 en §9 komt wel door; dat bewijst dat de fouten echt in het rapport staan.
    expect(report).toContain('docx-ongeldig')

    const strings = new Set<string>()
    const keys = new Set<string>()
    walk(doc.plan, strings, keys)
    walk(doc.meta, strings, keys)
    for (const m of [M.voornaam, M.contactNaam, M.telefoon, M.auteur]) expect([...strings].some((s) => s.includes(m))).toBe(true)
    const lc = report.toLowerCase()
    const gelekt = [...strings].filter((s) => s.length >= 3 && lc.includes(s.toLowerCase()))
    expect(gelekt).toEqual([])
    for (const m of ALLE_MARKERINGEN) expect(report).not.toContain(m)

    // Veldnamen: alleen als woord van een toegelaten vaste kop.
    const toegelaten = new Set(TOEGELATEN_KOPPEN.flatMap((k) => k.toLowerCase().split(/[^a-z0-9]+/)))
    const woorden = new Set(report.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
    const veldnamen = [...keys].filter((k) => !toegelaten.has(k.toLowerCase()))
    expect(veldnamen.length).toBeGreaterThan(10)
    expect(veldnamen.filter((k) => woorden.has(k.toLowerCase()))).toEqual([])
    const koppen = report.split('\n').filter((l) => !l.startsWith('  ')).map((l) => l.split(':')[0]!.replace(/ \(\d+\)$/, ''))
    for (const kop of koppen) expect(TOEGELATEN_KOPPEN).toContain(kop)

    // En de console kreeg nooit het plan of het Error-object.
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls)
    for (const m of ALLE_MARKERINGEN) expect(logged).not.toContain(m)
    expect(vi.mocked(console.error).mock.calls.flat()).not.toContain(metPlan)
  })
})

describe('de knop "Diagnose kopiëren"', () => {
  let root: Root | undefined
  let host: HTMLElement
  beforeAll(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  })
  afterEach(() => {
    act(() => root?.unmount())
    root = undefined
    host.remove()
    delete (navigator as { clipboard?: unknown }).clipboard
  })
  /** jsdom heeft geen klembord: een nep-klembord op navigator, alleen voor deze test. */
  const klembord = (clipboard: { writeText: (s: string) => Promise<void> }) =>
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })

  const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
  const POLICY: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }

  async function metOpenPlan() {
    host = document.createElement('div')
    document.body.append(host)
    const fake = chromeWindow()
    root = createRoot(host)
    await act(async () => root!.render(<App policy={POLICY} services={{ store: createMemoryConnector(), files: createFileConnector({ window: fake.window }), indexedDB: null }} />))
    await vi.waitFor(() => expect(button(t('app.openen'))).toBeTruthy())
    fake.choose(fixture('signaleringsplan/geldig/volledig.binnenzak').text, `${M.voornaam}.binnenzak`)
    await act(async () => button(t('app.openen'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe('Robin'))
  }

  it('schrijft alleen het rapport naar het klembord, zonder iets uit het open plan', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
    klembord({ writeText })
    await metOpenPlan()
    await act(async () => button(t('app.diagnoseKopieren'))!.click())
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const rapport = writeText.mock.calls[0]![0]
    expect(rapport.split('\n')[0]).toBe('Signaleringsplan diagnose (zonder inhoud)')
    // Geopend uit een gekozen bestand (File System Access): de app schrijft daar ook naartoe terug.
    expect(rapport).toContain('Connector: indexeddb+bestand\n')
    expect(rapport).toContain('File System Access: ja')
    const volledig = JSON.parse(fixture('signaleringsplan/geldig/volledig.binnenzak').text) as unknown
    const strings = new Set<string>()
    walk(volledig, strings, new Set())
    expect([...strings].filter((s) => s.length >= 4 && !/^\d{4}-\d{2}-\d{2}/.test(s) && rapport.includes(s))).toEqual([])
    expect(rapport).not.toContain(M.voornaam)
    expect(document.querySelector('.notices')?.textContent).toContain(t('app.diagnoseGekopieerd'))
  })

  it('zonder klembord toont de app het rapport in een alleen-lezen veld om zelf te kopiëren', async () => {
    klembord({ writeText: vi.fn(async () => Promise.reject(new DOMException('nee', 'NotAllowedError'))) })
    await metOpenPlan()
    await act(async () => button(t('app.diagnoseKopieren'))!.click())
    await vi.waitFor(() => expect(host.querySelector<HTMLTextAreaElement>('.diagnose-veld textarea')).not.toBeNull())
    const veld = host.querySelector<HTMLTextAreaElement>('.diagnose-veld textarea')!
    expect(veld.readOnly).toBe(true)
    expect(veld.value.split('\n')[0]).toBe('Signaleringsplan diagnose (zonder inhoud)')
    expect(veld.value).not.toContain('Robin')
    expect(document.querySelector('.notices')?.textContent).toContain(t('app.diagnoseMislukt'))
    await act(async () => button(t('app.diagnoseVerbergen'))!.click())
    expect(host.querySelector('.diagnose-veld')).toBeNull()
  })
})
