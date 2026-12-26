import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createKeySource, createKeyStore, type DevicePolicy } from '@binnenzak/core'
import { createEncryptedStore, createIndexedDbConnector } from '@binnenzak/connectors'
import { fixture } from '../../../packages/core/src/testkit'
import { t } from './i18n'

// #158 T3 en T11 (spec weergaven.md §7 en §10, B-56): de weergavekeuze in de app, met een
// testregister. Waarom een mock van het register en geen testhaak in de app: in de productiebuild
// zit alleen de mindmap in het register (de groep is dan verborgen); een testhaak zou daar
// meekomen. De mock bestaat alleen in deze test.

vi.mock('html-to-image', () => ({ toSvg: vi.fn(async () => ''), toPng: vi.fn(async () => '') }))
vi.mock('./views/registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('./views/registry')>()
  const TestBoom = () => <p data-testid="testboom">testweergave boom</p>
  return { ...real, VIEWS: [...real.VIEWS.filter((v) => v.key !== 'kaarten'), { key: 'kaarten', labelKey: 'weergaven.kaarten', Component: TestBoom }] }
})

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

const APP = 'gezinsplan'
let factory: IDBFactory
let root: Root | undefined
let host: HTMLElement | undefined

beforeEach(() => {
  factory = new IDBFactory()
  vi.stubGlobal('indexedDB', factory)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  vi.resetModules()
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

async function render() {
  const { default: App } = await import('./App')
  const { DeviceSessionContext } = await import('./deviceMode')
  const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => {
    root!.render(
      <DeviceSessionContext.Provider value={{ policy, startWipe: null, sessionEnded: false }}>
        <App />
      </DeviceSessionContext.Provider>,
    )
  })
}

const byText = (selector: string, text: string) => [...host!.querySelectorAll(selector)].find((b) => b.textContent?.trim() === text)
const click = async (el: Element | undefined | null) => {
  expect(el).toBeTruthy()
  await act(async () => (el as HTMLElement).click())
}
const group = () => host!.querySelector('[role="group"][aria-label="Toon het plan als"]')
const viewButton = (label: string) => [...(group()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label)
const pressed = () => [...(group()?.querySelectorAll('button[aria-pressed="true"]') ?? [])].map((b) => b.textContent)
const undoButton = () => host!.querySelector(`button[aria-label="${t('app.ongedaanMakenCtrlZ')}"]`) as HTMLButtonElement
const mindmapShown = () => host!.querySelector('.preview-pane .pv-frame') !== null

async function toEditor() {
  await vi.waitFor(() => {
    expect(host!.querySelector('.editor-pane, .start')).not.toBeNull()
    expect(host!.querySelector('.loading')).toBeNull()
  })
  if (host!.querySelector('.start')) await click(byText('button', t('start.nieuw')))
  await vi.waitFor(() => expect(host!.querySelector('.editor-pane')).not.toBeNull())
  await vi.waitFor(() => expect(host!.querySelector('.editor-pane .loading')).toBeNull())
}

/** Zet een plan met een nieuwere schemaVersion als bewaard plan: de app toont het alleen-lezen. */
async function storeNewerPlan() {
  const { openText } = await import('./format/gezinsplan')
  const { CURRENT_KEY, MIGRATED_KEY } = await import('./format/storageMigration')
  const text = fixture('toekomst/schema-99.binnenzak').text
  const id = openText(text).plan.id
  const keys = createKeyStore({ app: APP, indexedDB: factory })
  const store = createEncryptedStore(createIndexedDbConnector({ app: APP, indexedDB: factory }), { app: APP, keys: createKeySource(keys) })
  await store.saveAtomic(text, { id, name: APP }, { meta: { [MIGRATED_KEY]: true, [CURRENT_KEY]: id } })
  keys.close()
  store.close()
}

describe('weergavekeuze in de app (#158)', () => {
  it('T3: de testweergave verschijnt als knop boven de paginakeuze, en kiezen toont haar component in plaats van de mindmap', async () => {
    await render()
    await toEditor()
    expect(group()).not.toBeNull()
    // Boven de balk met papierformaat en oriëntatie (spec §7).
    expect(group()!.nextElementSibling?.classList.contains('preview-bar')).toBe(true)
    expect(pressed()).toEqual(['Mindmap'])
    expect(mindmapShown()).toBe(true)
    const pageSize = (host!.querySelector('.preview-bar select') as HTMLSelectElement).value

    await click(viewButton('Kaarten'))
    expect(pressed()).toEqual(['Kaarten'])
    expect(host!.querySelector('[data-testid="testboom"]')).not.toBeNull()
    expect(mindmapShown()).toBe(false)
    // Het papierformaat volgt de wissel niet (WCAG 3.2.2).
    expect((host!.querySelector('.preview-bar select') as HTMLSelectElement).value).toBe(pageSize)
    // Een wijziging van het plan: één undo-stap (B-56).
    expect(undoButton().disabled).toBe(false)
    await click(undoButton())
    expect(pressed()).toEqual(['Mindmap'])
    expect(mindmapShown()).toBe(true)
  })

  it('T11: in alleen-lezen werkt kiezen op het scherm, maar het plan, de undo en de opslag veranderen niet; een ander plan valt terug op zijn eigen keuze', async () => {
    await storeNewerPlan()
    await render()
    await toEditor()
    await vi.waitFor(() => expect(byText('h2', t('app.alleenLezen'))).toBeTruthy())
    const keysBefore = Object.keys(localStorage).sort()
    expect(pressed()).toEqual(['Mindmap'])

    await click(viewButton('Kaarten'))
    expect(pressed()).toEqual(['Kaarten'])
    expect(host!.querySelector('[data-testid="testboom"]')).not.toBeNull()
    expect(undoButton().disabled).toBe(true)
    expect(Object.keys(localStorage).sort()).toEqual(keysBefore)
    expect(sessionStorage.length).toBe(0)

    // Terug naar het eigen plan (een ander document): de keuze op het scherm valt weg.
    await click(byText('button', t('app.terugNaarMijnPlan')))
    await vi.waitFor(() => expect(byText('h2', t('app.alleenLezen'))).toBeUndefined())
    expect(pressed()).toEqual(['Mindmap'])
    expect(mindmapShown()).toBe(true)
  })
})

describe('één ding tegelijk (B-72)', () => {
  const paneButton = (label: string) => byText('.pane-switch button', label) as HTMLButtonElement
  const editor = () => host!.querySelector('.editor-pane') as HTMLElement
  const preview = () => host!.querySelector('.preview-pane') as HTMLElement

  it('opent op Schrijven: het blad is opgebouwd maar inert en verborgen voor een schermlezer', async () => {
    await render()
    await toEditor()
    expect(paneButton(t('app.paneelPlan')).getAttribute('aria-pressed')).toBe('true')
    expect(editor().hidden).toBe(false)
    expect(preview().hasAttribute('inert')).toBe(true)
    expect(preview().getAttribute('aria-hidden')).toBe('true')
    // Afdrukken en exporteren maken hun beeld uit het blad: het staat dus wel in de DOM.
    expect(mindmapShown()).toBe(true)
  })

  it('Bekijken toont het blad en verbergt het plan; Schrijven keert terug', async () => {
    await render()
    await toEditor()
    await click(paneButton(t('app.paneelBlad')))
    expect(paneButton(t('app.paneelBlad')).getAttribute('aria-pressed')).toBe('true')
    expect(editor().hidden).toBe(true)
    expect(preview().hasAttribute('inert')).toBe(false)
    expect(preview().hasAttribute('aria-hidden')).toBe(false)
    expect(group()).not.toBeNull()

    await click(paneButton(t('app.paneelPlan')))
    expect(editor().hidden).toBe(false)
    expect(preview().hasAttribute('inert')).toBe(true)
  })

  it('de keuze overzicht of stap voor stap staat in het plan, niet in de kop', async () => {
    await render()
    await toEditor()
    expect(host!.querySelector('.topbar nav.tabs')).toBeNull()
    expect(host!.querySelector('.editor-pane .editor-bar nav.tabs')).not.toBeNull()
  })
})
