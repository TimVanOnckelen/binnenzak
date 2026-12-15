import { IDBFactory } from 'fake-indexeddb'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HANDOFF_KEY, RECENT_DATABASE, createRecentStore } from '@binnenzak/core'
import { APPS } from './apps'
import { formatDate, formatTime, t } from './i18n'
import { createModeSource } from './policy'
import { RecentList } from './RecentList'
import { cleanup, click, flush, render, waitFor } from './test/render'

// #106, shell.md §5.3, B-30: alleen app en tijdstip, nooit een titel. "Sam Peeters" staat voor
// een naam die nooit in de lijst, een melding of een log mag belanden (ADR-0001, B-22).
const NAAM = 'Sam Peeters'
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  sessionStorage.clear()
})

async function seed(factory: IDBFactory, ats: string[]) {
  let i = 0
  const store = createRecentStore({
    app: 'gezinsplan',
    mode: () => 'personal',
    indexedDB: factory,
    now: () => new Date(ats[i]),
    log: () => {},
  })
  for (; i < ats.length; i++) await store.add({ kind: 'indexeddb', key: uuid(i + 1) })
  store.close()
}

const personal = () => createModeSource('personal')

const items = (c: HTMLElement) => [...c.querySelectorAll('.recent-list > li')]

describe('RecentList', () => {
  it('toont alleen wat list() geeft, nieuwste eerst, met datum en tijd in nl-BE', async () => {
    const factory = new IDBFactory()
    await seed(factory, ['2026-12-15T13:05:00.000Z', '2026-12-14T08:30:00.000Z'])
    const { container } = render(<RecentList mode={personal()} apps={APPS} indexedDB={factory} />)
    await waitFor(() => expect(items(container)).toHaveLength(2))
    const [first, second] = items(container).map((li) => li.querySelector('a')!)
    const at = new Date('2026-12-15T13:05:00.000Z')
    expect(first.textContent).toBe(
      t('shell.recent.item', { app: t('shell.app.gezinsplan'), datum: formatDate(at), tijd: formatTime(at) }),
    )
    expect(first.getAttribute('href')).toBe('/gezinsplan/')
    // Geen document-ID in de URL (shell.md §2.3).
    expect(first.getAttribute('href')).not.toContain(uuid(1))
    expect(second.textContent).toContain(formatDate(new Date('2026-12-14T08:30:00.000Z')))
    // Een lijst die als lijst aangekondigd wordt.
    expect(container.querySelector('.recent-list')!.tagName).toBe('UL')
    expect(container.querySelector('.recent-list')!.getAttribute('role')).toBe('list')
  })

  it('toont een record met een titel erin niet (strikte lezer in core)', async () => {
    const factory = new IDBFactory()
    await seed(factory, ['2026-12-15T13:05:00.000Z'])
    // Een kwaadwillige of oudere schrijver zet een extra veld met een naam.
    await new Promise<void>((resolve, reject) => {
      const req = factory.open(RECENT_DATABASE)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('refs', 'readwrite')
        tx.objectStore('refs').put({
          id: `gezinsplan:indexeddb:${uuid(9)}`, v: 1, app: 'gezinsplan', kind: 'indexeddb', key: uuid(9),
          at: '2026-12-15T14:00:00.000Z', titel: NAAM,
        })
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => reject(tx.error)
      }
    })
    const { container } = render(<RecentList mode={personal()} apps={APPS} indexedDB={factory} />)
    await waitFor(() => expect(items(container)).toHaveLength(1))
    expect(container.textContent).not.toContain(NAAM)
  })

  it('Vergeten: na herladen (nieuwe mount) blijft de verwijzing weg', async () => {
    const factory = new IDBFactory()
    await seed(factory, ['2026-12-15T13:05:00.000Z'])
    const first = render(<RecentList mode={personal()} apps={APPS} indexedDB={factory} />)
    await waitFor(() => expect(items(first.container)).toHaveLength(1))
    const forget = items(first.container)[0].querySelector('button')!
    expect(forget.textContent).toBe(t('shell.recent.vergeten'))
    // De toegankelijke naam bevat het zichtbare label en het tijdstip (WCAG 2.5.3).
    expect(forget.getAttribute('aria-label')).toContain(t('shell.recent.vergeten'))
    expect(forget.getAttribute('aria-label')).toContain(formatTime(new Date('2026-12-15T13:05:00.000Z')))
    click(forget)
    await waitFor(() => expect(items(first.container)).toHaveLength(0))
    await waitFor(() => expect(first.container.querySelector('[role="status"]')!.textContent).toBe(t('shell.recent.vergetenGelukt')))
    // De focus valt niet op <body> (WCAG 2.4.3).
    expect(document.activeElement?.id).toBe('recent-kop')
    first.unmount()

    const second = render(<RecentList mode={personal()} apps={APPS} indexedDB={factory} />)
    await waitFor(() => expect(second.container.textContent).toContain(t('shell.recent.leeg')))
    expect(items(second.container)).toHaveLength(0)
  })

  it('Lijst wissen: na herladen (nieuwe mount) blijft de lijst leeg', async () => {
    const factory = new IDBFactory()
    await seed(factory, ['2026-12-15T13:05:00.000Z', '2026-12-15T13:06:00.000Z', '2026-12-15T13:07:00.000Z'])
    const first = render(<RecentList mode={personal()} apps={APPS} indexedDB={factory} />)
    await waitFor(() => expect(items(first.container)).toHaveLength(3))
    const clear = [...first.container.querySelectorAll('button')].find((b) => b.textContent === t('shell.recent.wissen'))
    click(clear)
    await waitFor(() => expect(items(first.container)).toHaveLength(0))
    await waitFor(() => expect(first.container.querySelector('[role="status"]')!.textContent).toBe(t('shell.recent.wissenGelukt')))
    first.unmount()

    const second = render(<RecentList mode={personal()} apps={APPS} indexedDB={factory} />)
    await waitFor(() => expect(second.container.textContent).toContain(t('shell.recent.leeg')))
    expect(items(second.container)).toHaveLength(0)
  })

  it('in shared: geen blok in de DOM en IndexedDB wordt nooit geopend', async () => {
    const factory = new IDBFactory()
    const open = vi.spyOn(factory, 'open')
    const { container } = render(<RecentList mode={createModeSource('shared')} apps={APPS} indexedDB={factory} />)
    await flush()
    expect(container.innerHTML).toBe('')
    expect(open).not.toHaveBeenCalled()
    // Een onverwachte modus telt ook als gedeeld (fail-closed).
    const other = render(<RecentList mode={{ get: () => 'gedeeld' as never, subscribe: () => () => {} }} apps={APPS} indexedDB={factory} />)
    await flush()
    expect(other.container.innerHTML).toBe('')
    expect(open).not.toHaveBeenCalled()
  })

  it('een list() die faalt: lege lijst, geen melding, en geen naam in console of DOM', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m))
    const broken = {
      open: () => {
        throw new DOMException(NAAM, 'UnknownError')
      },
    } as unknown as IDBFactory
    const { container } = render(<RecentList mode={personal()} apps={APPS} indexedDB={broken} />)
    await waitFor(() => expect(container.textContent).toContain(t('shell.recent.leeg')))
    expect(items(container)).toHaveLength(0)
    expect(container.querySelector('[role="status"]')!.textContent).toBe('')
    expect(container.textContent).not.toContain(NAAM)
    for (const spy of spies) for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toContain(NAAM)
  })

  it('een klik schrijft binnenzak_open met {app, key} en navigeert in hetzelfde tabblad', async () => {
    const factory = new IDBFactory()
    await seed(factory, ['2026-12-15T13:05:00.000Z'])
    const navigate = vi.fn()
    const { container } = render(<RecentList mode={personal()} apps={APPS} indexedDB={factory} navigate={navigate} />)
    await waitFor(() => expect(items(container)).toHaveLength(1))
    click(items(container)[0].querySelector('a'))
    expect(JSON.parse(sessionStorage.getItem(HANDOFF_KEY)!)).toEqual({ app: 'gezinsplan', key: uuid(1) })
    expect(navigate).toHaveBeenCalledWith('/gezinsplan/')
  })

  it('met een modifier-toets: geen overdracht, de browser beslist', async () => {
    const factory = new IDBFactory()
    await seed(factory, ['2026-12-15T13:05:00.000Z'])
    const navigate = vi.fn()
    const { container } = render(<RecentList mode={personal()} apps={APPS} indexedDB={factory} navigate={navigate} />)
    await waitFor(() => expect(items(container)).toHaveLength(1))
    const link = items(container)[0].querySelector('a')!
    // jsdom navigeert niet; de standaardactie pas op document opvangen, ná de handler van React,
    // zodat de test echt de modifier-toets controleert en niet defaultPrevented.
    const prevent = (e: Event) => e.preventDefault()
    document.addEventListener('click', prevent)
    click(link, { ctrlKey: true })
    document.removeEventListener('click', prevent)
    expect(sessionStorage.getItem(HANDOFF_KEY)).toBeNull()
    expect(navigate).not.toHaveBeenCalled()
  })
  it('een tweede Vergeten leest de status opnieuw voor: eerst leeg, dan de tekst (WCAG 4.1.3)', async () => {
    const factory = new IDBFactory()
    await seed(factory, ['2026-12-15T13:05:00.000Z', '2026-12-15T13:06:00.000Z'])
    const { container } = render(<RecentList mode={personal()} apps={APPS} indexedDB={factory} />)
    await waitFor(() => expect(items(container)).toHaveLength(2))
    const status = container.querySelector('[role="status"]')!
    const seen: string[] = []
    const observer = new MutationObserver(() => seen.push(status.textContent ?? ''))
    observer.observe(status, { childList: true, characterData: true, subtree: true })
    click(items(container)[0].querySelector('button'))
    await waitFor(() => expect(status.textContent).toBe(t('shell.recent.vergetenGelukt')))
    click(items(container)[0].querySelector('button'))
    await waitFor(() => expect(items(container)).toHaveLength(0))
    await waitFor(() => expect(status.textContent).toBe(t('shell.recent.vergetenGelukt')))
    observer.disconnect()
    // Zonder de lege tussenstap zou de tweede melding geen DOM-wijziging zijn, en dus niet voorgelezen.
    const ok = t('shell.recent.vergetenGelukt')
    expect(seen.filter((v) => v === ok)).toHaveLength(2)
    expect(seen.lastIndexOf('')).toBeGreaterThan(seen.indexOf(ok))
  })

  it('verdwijnt meteen als de modus tijdens de sessie shared wordt', async () => {
    const factory = new IDBFactory()
    await seed(factory, ['2026-12-15T13:05:00.000Z'])
    const mode = createModeSource('personal')
    const { container } = render(<RecentList mode={mode} apps={APPS} indexedDB={factory} />)
    await waitFor(() => expect(items(container)).toHaveLength(1))
    act(() => mode.toShared())
    expect(container.innerHTML).toBe('')
  })
  it('de stores en de overdracht lezen de actuele modus, niet die van bij de mount', async () => {
    const factory = new IDBFactory()
    await seed(factory, ['2026-12-15T13:05:00.000Z'])
    let current: 'personal' | 'shared' = 'personal'
    // Een bron die (nog) niet meldt: React toont de lijst nog, maar elke opslagactie moet al shared zien.
    const mode = { get: () => current, subscribe: () => () => {} }
    const navigate = vi.fn()
    const { container } = render(<RecentList mode={mode} apps={APPS} indexedDB={factory} navigate={navigate} />)
    await waitFor(() => expect(items(container)).toHaveLength(1))
    current = 'shared'
    click(items(container)[0].querySelector('a'))
    expect(sessionStorage.getItem(HANDOFF_KEY)).toBeNull()
    expect(navigate).toHaveBeenCalledWith('/gezinsplan/')
    // In shared doet de store niets: de verwijzing blijft in de database staan (niets gelezen of geschreven).
    const check = createRecentStore({ app: 'gezinsplan', mode: () => 'personal', indexedDB: factory, log: () => {} })
    click(items(container)[0].querySelector('button'))
    await flush()
    expect(await check.list()).toHaveLength(1)
    check.close()
  })
})
