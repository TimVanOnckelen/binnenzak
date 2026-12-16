// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LICENSE_SHARED_KEY } from './devicePolicy'
import {
  browserWipeDeps,
  clearRenderedPlan,
  endSharedSession,
  escalateToShared,
  isSessionEndedUrl,
  markLicenseShared,
  sessionEndReason,
  sessionEndedUrl,
  type SessionEndReason,
} from './deviceSession'
import type { SessionChannel } from './sessionChannel'
import { expectNothingStored, watchIndexedDb, type WatchedIndexedDb } from './testkit'

// #172: verhuisd uit Gezinsplan (deviceMode.ts). #13, #19, ADR-0007: de modus `shared` laat niets
// achter. Alleen fictieve gegevens.

const DBS = ['binnenzak-testapp', 'binnenzak-testapp-sleutels', 'binnenzak-recent']
const INHOUD = 'Fictief kind Sam'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

async function seed(watched: WatchedIndexedDb, names: string[]) {
  for (const name of names) {
    await new Promise<void>((resolve, reject) => {
      const req = watched.factory.open(name, 1)
      req.onupgradeneeded = () => req.result.createObjectStore('s').put(INHOUD, 'k')
      req.onsuccess = () => {
        req.result.close()
        resolve()
      }
      req.onerror = () => reject(req.error)
    })
  }
  // Vanaf hier telt elke open: het wissen zelf mag niets openen.
  watched.opened.length = 0
}

function fakeChannel() {
  const sent: unknown[] = []
  const channel: SessionChannel = { postMessage: (m) => sent.push(m), close: () => {}, onmessage: null }
  return { sent, open: () => channel }
}

describe('URL van het eindscherm', () => {
  it.each([
    ['afgemeld', 'beeindigd'],
    ['tabblad', 'tabblad'],
    ['gedeeld', 'gedeeld'],
  ] as [SessionEndReason, string][])('%s gaat heen en terug via ?sessie=%s', (reason, value) => {
    expect(sessionEndedUrl(reason)).toBe(`./?sessie=${value}`)
    expect(sessionEndReason(`?sessie=${value}`)).toBe(reason)
    expect(isSessionEndedUrl(`?sessie=${value}`)).toBe(true)
  })

  it('een onbekende waarde is geen einde', () => {
    expect(sessionEndReason('?sessie=iets')).toBeNull()
    expect(isSessionEndedUrl('')).toBe(false)
  })
})

describe('browserWipeDeps', () => {
  it('neemt de databases van de app mee, en sessionStorage alleen als gevraagd', () => {
    const deps = browserWipeDeps({ knownDatabases: DBS, withSession: false })
    expect(deps.knownDatabases).toEqual(DBS)
    expect(deps.sessionStorage).toBeUndefined()
    expect(browserWipeDeps({ knownDatabases: DBS, withSession: true }).sessionStorage?.()).toBe(window.sessionStorage)
  })

  it('een kopie van de lijst: de aanroeper kan ze achteraf niet inkorten', () => {
    const list = [...DBS]
    const deps = browserWipeDeps({ knownDatabases: list, withSession: false })
    list.length = 0
    expect(deps.knownDatabases).toEqual(DBS)
  })
})

describe('endSharedSession (shared bewaart niets)', () => {
  it('wist de databases, localStorage en sessionStorage, verwittigt de andere tabbladen en navigeert', async () => {
    const watched = watchIndexedDb()
    await seed(watched, DBS)
    localStorage.setItem('gezinsplan_autosave', INHOUD)
    sessionStorage.setItem('iets', INHOUD)
    const navigate = vi.fn()
    const ch = fakeChannel()
    const result = await endSharedSession({ knownDatabases: DBS, navigate, openChannel: ch.open })
    expect(result.ok).toBe(true)
    await expectNothingStored(watched, [localStorage, sessionStorage])
    expect(ch.sent).toEqual([{ type: 'beeindigd' }])
    expect(navigate).toHaveBeenCalledWith('./?sessie=beeindigd')
  })

  it('houdt alleen de markering van de licentie', async () => {
    const watched = watchIndexedDb()
    sessionStorage.setItem(LICENSE_SHARED_KEY, '1')
    sessionStorage.setItem('iets', INHOUD)
    await endSharedSession({ knownDatabases: DBS, reason: 'tabblad', navigate: () => {}, openChannel: fakeChannel().open })
    expect(sessionStorage.length).toBe(1)
    expect(sessionStorage.getItem(LICENSE_SHARED_KEY)).toBe('1')
    await expectNothingStored(watched)
  })

  it('tabblad: verwittigt de andere tabbladen niet', async () => {
    watchIndexedDb()
    const ch = fakeChannel()
    const navigate = vi.fn()
    await endSharedSession({ knownDatabases: DBS, reason: 'tabblad', navigate, openChannel: ch.open })
    expect(ch.sent).toEqual([])
    expect(navigate).toHaveBeenCalledWith('./?sessie=tabblad')
  })

  it('navigeert ook als het wissen niet helemaal lukt (het geheugen moet weg)', async () => {
    watchIndexedDb()
    const navigate = vi.fn()
    const result = await endSharedSession({
      knownDatabases: DBS,
      navigate,
      openChannel: fakeChannel().open,
      wipe: async () => ({ ok: false, failed: ['indexeddb'] }),
    })
    expect(result.ok).toBe(false)
    expect(navigate).toHaveBeenCalledWith('./?sessie=beeindigd')
  })
})

describe('escalateToShared', () => {
  it('markeert eerst, verwittigt, wist databases en localStorage en laat sessionStorage staan', async () => {
    const watched = watchIndexedDb()
    await seed(watched, DBS)
    localStorage.setItem('gezinsplan_page_size', 'A3')
    sessionStorage.setItem('aanmelding', 'blijft')
    const ch = fakeChannel()
    const navigate = vi.fn()
    let markedBeforeWipe = false
    await escalateToShared({
      knownDatabases: DBS,
      navigate,
      openChannel: ch.open,
      wipe: async (deps) => {
        markedBeforeWipe = sessionStorage.getItem(LICENSE_SHARED_KEY) === '1'
        const { wipeOrigin } = await import('./wipe')
        return wipeOrigin(deps)
      },
    })
    expect(markedBeforeWipe).toBe(true)
    expect(ch.sent).toEqual([{ type: 'gedeeld' }])
    expect(navigate).toHaveBeenCalledWith('./?sessie=gedeeld')
    expect(sessionStorage.getItem('aanmelding')).toBe('blijft')
    expect(sessionStorage.getItem(LICENSE_SHARED_KEY)).toBe('1')
    await expectNothingStored(watched)
  })

  it('announce: false zendt niets uit (het bericht kwam van een ander tabblad)', async () => {
    watchIndexedDb()
    const ch = fakeChannel()
    await escalateToShared({ knownDatabases: DBS, announce: false, navigate: () => {}, openChannel: ch.open })
    expect(ch.sent).toEqual([])
  })
})

describe('markLicenseShared en clearRenderedPlan', () => {
  it('markLicenseShared schrijft alleen 1 en verdraagt een geblokkeerde opslag', () => {
    markLicenseShared()
    expect(sessionStorage.getItem(LICENSE_SHARED_KEY)).toBe('1')
    expect(() =>
      markLicenseShared({
        setItem: () => {
          throw new DOMException('x', 'SecurityError')
        },
      }),
    ).not.toThrow()
  })

  it('clearRenderedPlan maakt #root leeg', () => {
    document.body.innerHTML = `<div id="root"><p>${INHOUD}</p></div>`
    clearRenderedPlan()
    expect(document.getElementById('root')?.textContent).toBe('')
    document.body.innerHTML = ''
  })
})
