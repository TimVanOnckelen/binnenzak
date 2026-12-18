import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RECENT_DATABASE, type DevicePolicy } from '@binnenzak/core'
import { CURRENT_KEY, createFileConnector, createMemoryConnector, type LocalStore } from '@binnenzak/connectors'
import { commentsOf } from './collab'
import { setKopTekst } from './edit/planEdit'
import { openText } from './format/signaleringsplan'
import { t } from './i18n'
import App from './App'
import { M, metMarkeringen, testSession } from './test/markeerplan'
import { chromeWindow, safariWindow } from './test/fakeFiles'

/*
 * #178, na de review van PR #209:
 * 1. Na sluiten is `storedId` weer null: een heropend plan komt opnieuw in de recente lijst.
 * 2. Een verwijderde opmerking komt nooit terug via ongedaan maken of opnieuw doen (ADR-0001):
 *    ook de snapshots op de stapels krijgen de grafsteen.
 * 3. Kopiëren van de helpdeskgegevens mislukt: de focus gaat naar het veld met de gegevens (WCAG 2.4.3).
 */

const OPMERKING = 'MARKEER-opmerking-Griet-verwijderd'
const AUTEUR = 'MARKEER-auteur-Sofie'
const T0 = Date.parse('2026-12-18T09:00:00Z')

describe('een verwijderde opmerking is definitief (ADR-0001, spec §5.1)', () => {
  function metOpmerking() {
    const ts = testSession(createFileConnector({ window: safariWindow().window }))
    ts.session.newPlan()
    ts.session.update(metMarkeringen(ts.session.snapshot().doc!.plan))
    ts.session.setAuthor(AUTEUR)
    ts.setNow(T0 + 60_000)
    ts.session.addComment(ts.session.snapshot().doc!.plan.kop.id, OPMERKING)
    // Nog een bewerking na de opmerking, zodat de opmerking in meer dan één snapshot staat.
    ts.setNow(T0 + 120_000)
    ts.session.update(setKopTekst(ts.session.snapshot().doc!.plan, 'achternaam', 'Ander'), { soort: 'bewerkt' })
    const id = commentsOf(ts.session.snapshot().doc!.meta).find((c) => c.text === OPMERKING)!.id
    ts.setNow(T0 + 180_000)
    ts.session.deleteComment(id)
    return { ...ts, id }
  }

  const bevatOpmerking = (ts: ReturnType<typeof metOpmerking>) => {
    const meta = ts.session.snapshot().doc!.meta
    return JSON.stringify(meta).includes(OPMERKING) || commentsOf(meta).some((c) => c.id === ts.id && (c.by !== null || c.text !== '' || !c.deleted))
  }

  it('Ctrl+Z draait andere bewerkingen terug, maar brengt de tekst en de naam nooit terug', async () => {
    const ts = metOpmerking()
    const tomb = commentsOf(ts.session.snapshot().doc!.meta).find((c) => c.id === ts.id)!
    expect(tomb.deleted).toBe(true)
    expect(JSON.stringify(tomb)).not.toContain(OPMERKING)
    expect(JSON.stringify(tomb)).not.toContain(AUTEUR)

    // Verwijderen is geen undo-stap: de eerste undo draait de achternaam terug.
    expect(ts.session.snapshot().doc!.plan.kop.achternaam).toBe('Ander')
    ts.session.undo()
    expect(ts.session.snapshot().doc!.plan.kop.achternaam).not.toBe('Ander')
    expect(bevatOpmerking(ts)).toBe(false)
    expect(commentsOf(ts.session.snapshot().doc!.meta).find((c) => c.id === ts.id)).toEqual(tomb)

    // Undo tot het begin en weer redo tot het einde: op geen enkel punt staat de opmerking er.
    while (ts.session.snapshot().canUndo) {
      ts.session.undo()
      expect(JSON.stringify(ts.session.snapshot().doc!.meta)).not.toContain(OPMERKING)
    }
    while (ts.session.snapshot().canRedo) {
      ts.session.redo()
      expect(JSON.stringify(ts.session.snapshot().doc!.meta)).not.toContain(OPMERKING)
      expect(commentsOf(ts.session.snapshot().doc!.meta).some((c) => c.by === AUTEUR && !c.deleted)).toBe(false)
    }

    // En ook niet in wat lokaal bewaard werd.
    await ts.session.flush()
    const id = (await ts.store.getMeta(CURRENT_KEY)) as string
    const { text } = await ts.store.open({ connector: 'indexeddb', id, name: 'signaleringsplan', etag: '' })
    expect(text).not.toContain(OPMERKING)
    expect(commentsOf(openText(text).meta).find((c) => c.id === ts.id)?.deleted).toBe(true)
  })

  it('opnieuw doen vervalt na verwijderen, zoals na elke nieuwe wijziging', () => {
    const ts = testSession(createFileConnector({ window: safariWindow().window }))
    ts.session.newPlan()
    ts.session.setAuthor(AUTEUR)
    ts.session.addComment(ts.session.snapshot().doc!.plan.kop.id, OPMERKING)
    ts.session.update(setKopTekst(ts.session.snapshot().doc!.plan, 'voornaam', M.voornaam), { soort: 'bewerkt' })
    ts.session.undo()
    expect(ts.session.snapshot().canRedo).toBe(true)
    const id = commentsOf(ts.session.snapshot().doc!.meta)[0]!.id
    ts.session.deleteComment(id)
    expect(ts.session.snapshot().canRedo).toBe(false)
    ts.session.redo()
    ts.session.undo()
    ts.session.undo()
    expect(JSON.stringify(ts.session.snapshot().doc)).not.toContain(OPMERKING)
  })
})

describe('storedId na sluiten (recente lijst)', () => {
  it('sluiten zet storedId terug op null, en opnieuw openen zet het weer', async () => {
    const ts = testSession(createFileConnector({ window: safariWindow().window }))
    ts.session.newPlan()
    await ts.session.flush()
    const id = ts.session.snapshot().storedId
    expect(id).toBeTruthy()
    await ts.session.close()
    expect(ts.session.snapshot().storedId).toBeNull()
    await ts.session.start()
    expect(ts.session.snapshot().storedId).toBe(id)
  })
})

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
  localStorage.clear()
})

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

async function render(services: { store: LocalStore; indexedDB?: IDBFactory }) {
  const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
  root = createRoot(host)
  await act(async () =>
    root!.render(<App policy={policy} services={{ store: services.store, files: createFileConnector({ window: chromeWindow().window }), indexedDB: services.indexedDB }} />),
  )
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
}

async function rawRecent(factory: IDBFactory): Promise<Record<string, unknown>[]> {
  if (!(await factory.databases()).some((d) => d.name === RECENT_DATABASE)) return []
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = factory.open(RECENT_DATABASE)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const r = db.transaction('refs').objectStore('refs').getAll()
      r.onsuccess = () => resolve(r.result as Record<string, unknown>[])
      r.onerror = () => reject(r.error)
    })
  } finally {
    db.close()
  }
}

describe('recente lijst na sluiten en heropenen', () => {
  it('na "Lijst wissen" komt een heropend plan opnieuw in de lijst', async () => {
    const factory = new IDBFactory()
    await render({ store: createMemoryConnector(), indexedDB: factory })
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    await vi.waitFor(async () => expect((await rawRecent(factory)).length).toBe(1))
    await act(async () => button(t('app.sluiten'))!.click())
    await vi.waitFor(() => expect(button(t('start.lijstWissen'))).toBeTruthy())
    await act(async () => button(t('start.lijstWissen'))!.click())
    await vi.waitFor(async () => expect((await rawRecent(factory)).length).toBe(0))
    await vi.waitFor(() => expect(button(t('app.bewaardPlanOpenen'))).toBeTruthy())
    await act(async () => button(t('app.bewaardPlanOpenen'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    await vi.waitFor(async () => expect((await rawRecent(factory)).length).toBe(1))
  })
})

describe('helpdeskgegevens kopiëren mislukt (WCAG 2.4.3)', () => {
  it('de focus gaat naar het veld met de gegevens, dat alles selecteert', async () => {
    // jsdom heeft geen klembord: een nep-klembord dat weigert, alleen voor deze test.
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(async () => Promise.reject(new DOMException('nee', 'NotAllowedError'))) },
      configurable: true,
    })
    await render({ store: createMemoryConnector() })
    const knop = button(t('app.diagnoseKopieren'))!
    // De uitleg hoort bij de knop, voor schermlezers ook.
    expect(document.getElementById(knop.getAttribute('aria-describedby')!)?.textContent).toBe(t('app.diagnoseUitleg'))
    await act(async () => knop.click())
    await vi.waitFor(() => expect(host.querySelector('.diagnose-veld textarea')).not.toBeNull())
    const veld = host.querySelector<HTMLTextAreaElement>('.diagnose-veld textarea')!
    await vi.waitFor(() => expect(document.activeElement).toBe(veld))
    expect(veld.selectionStart).toBe(0)
    expect(veld.selectionEnd).toBe(veld.value.length)
    expect(document.querySelector('.notices')?.textContent).toContain(t('app.diagnoseMislukt'))
  })
})
