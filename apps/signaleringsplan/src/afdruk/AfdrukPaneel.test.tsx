import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { strFromU8, unzip as unzipSync } from '../export/leesZip'
import { fixture } from '../../../../packages/core/src/testkit'
import { openText } from '../format/signaleringsplan'
import { t } from '../i18n'
import { AfdrukPaneel } from './AfdrukPaneel'
import { bouwDocx } from '../export/docx'

// De echte bouwer blijft in gebruik; de mock laat toe te toetsen dat hij bij weigeren niet wordt aangeroepen.
vi.mock('../export/docx', async (orig) => {
  const echt = await orig<typeof import('../export/docx')>()
  return { ...echt, bouwDocx: vi.fn(echt.bouwDocx) }
})

/* #182: de papierinstelling wordt nergens bewaard (ADR-0007), de bevestiging bij een versleutelde herkomst
   (spec §5.4) en de melding bij overloop (spec §6.3). */

let root: Root | undefined
let host: HTMLElement
const plan = openText(fixture('signaleringsplan/geldig/volledig.binnenzak').text).plan

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
})

function toon(opts: { versleuteld?: boolean; shared?: boolean; sluiten?: () => void; melding?: (t: string) => void } = {}) {
  root = createRoot(host)
  act(() => root!.render(<AfdrukPaneel plan={plan} versleuteldeHerkomst={opts.versleuteld ?? false} shared={opts.shared ?? false} melding={opts.melding ?? (() => {})} onSluiten={opts.sluiten ?? (() => {})} />))
}
const klik = (el: Element) => act(() => (el as HTMLElement).click())
const knop = (tekst: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === tekst)!
const veld = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.includes(label))!.querySelector('input')!

describe('papierinstelling in de modus shared (ADR-0007)', () => {
  it('schrijft bij kiezen en afdrukken niets naar localStorage, sessionStorage, IndexedDB of cookies', () => {
    const sets = [vi.spyOn(Storage.prototype, 'setItem'), vi.spyOn(Storage.prototype, 'removeItem'), vi.spyOn(Storage.prototype, 'clear')]
    const idb = { open: vi.fn(), databases: vi.fn() }
    vi.stubGlobal('indexedDB', idb)
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const cookie = document.cookie
    toon()
    klik(veld(t('afdruk.papier.a3')))
    klik(veld(t('afdruk.richting.staand')))
    klik(veld(t('afdruk.groter')))
    klik(knop(t('afdruk.afdrukken')))
    expect(print).toHaveBeenCalledTimes(1)
    for (const s of sets) expect(s).not.toHaveBeenCalled()
    expect(idb.open).not.toHaveBeenCalled()
    expect(idb.databases).not.toHaveBeenCalled()
    expect(document.cookie).toBe(cookie)
    expect(localStorage.length + sessionStorage.length).toBe(0)
  })

  it('heeft de vinkjes uit en onthoudt ze niet: een nieuw venster begint weer standaard', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    toon()
    for (const l of ['afdruk.achternaam', 'afdruk.contactgegevens'] as const) expect(veld(t(l)).checked).toBe(false)
    klik(veld(t('afdruk.achternaam')))
    expect(veld(t('afdruk.achternaam')).checked).toBe(true)
    act(() => root!.unmount())
    toon()
    expect(veld(t('afdruk.achternaam')).checked).toBe(false)
  })
})

describe('afdrukken van een plan uit een versleuteld bestand (spec §5.4)', () => {
  it('drukt niet af als de bevestiging geweigerd wordt', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const confirm = vi.spyOn(window, 'confirm')
    toon({ versleuteld: true })
    klik(knop(t('afdruk.afdrukken')))
    const dlg = document.querySelector('dialog')!
    expect(document.getElementById(dlg.getAttribute('aria-describedby')!)?.textContent).toBe(t('versleuteling.passphraseSavePlainConfirm'))
    klik([...dlg.querySelectorAll('button')].find((b) => b.textContent === t('editor.annuleren'))!)
    expect(confirm).not.toHaveBeenCalled()
    expect(print).not.toHaveBeenCalled()
    expect(document.querySelector('.afdruk-wortel')).toBeNull()
  })
  it('drukt af na bevestiging', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    toon({ versleuteld: true })
    klik(knop(t('afdruk.afdrukken')))
    klik([...document.querySelectorAll('dialog button')].find((b) => b.textContent === t('afdruk.tochAfdrukken'))!)
    expect(print).toHaveBeenCalledTimes(1)
  })
  it('vraagt geen bevestiging bij een gewoon plan', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const confirm = vi.spyOn(window, 'confirm')
    toon()
    klik(knop(t('afdruk.afdrukken')))
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('als het bord ook bij het minimum niet past (spec §6.3)', () => {
  it('meldt het en gaat naar de leesversie in plaats van verder te verkleinen', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 5000 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 100 })
    const melding = vi.fn()
    toon({ melding })
    klik(knop(t('afdruk.afdrukken')))
    expect(melding).toHaveBeenCalledWith(t('afdruk.pastNiet'))
    expect(document.querySelector('.afdruk-wortel')?.getAttribute('data-modus')).toBe('leesversie')
  })
  it('geeft geen melding en blijft bij het bord als het past', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const melding = vi.fn()
    toon({ melding })
    klik(knop(t('afdruk.afdrukken')))
    expect(melding).not.toHaveBeenCalled()
    expect(document.querySelector('.afdruk-wortel')?.getAttribute('data-modus')).toBe('bord')
  })
})

describe('zwart-wit afdrukken op verzoek (#182)', () => {
  it('zet de klasse afdruk-zw op het blad, standaard uit en niet bewaard', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const set = vi.spyOn(Storage.prototype, 'setItem')
    toon()
    expect(veld(t('afdruk.zwartWit')).checked).toBe(false)
    klik(knop(t('afdruk.afdrukken')))
    expect(document.querySelector('.afdruk-wortel')?.classList.contains('afdruk-zw')).toBe(false)
    act(() => root!.unmount())
    toon()
    klik(veld(t('afdruk.zwartWit')))
    klik(knop(t('afdruk.afdrukken')))
    expect(document.querySelector('.afdruk-wortel')?.classList.contains('afdruk-zw')).toBe(true)
    expect(set).not.toHaveBeenCalled()
  })
})

describe('focus van het paneel (WCAG 2.4.3)', () => {
  it('gaat bij openen naar de kop en bij sluiten terug naar de knop', () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    toon()
    const kop = host.querySelector('h2')!
    expect(kop.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(kop)
    act(() => root!.unmount())
    root = undefined
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })
})

describe('afdrukken in de modus shared (ADR-0007, spec §5.4)', () => {
  it('waarschuwt eerst voor een bestand in Downloads en drukt pas af na bevestigen', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const confirm = vi.spyOn(window, 'confirm')
    toon({ shared: true })
    klik(knop(t('afdruk.afdrukken')))
    expect(print).not.toHaveBeenCalled()
    expect(document.querySelector('dialog')?.textContent).toContain(t('afdruk.sharedBevestig'))
    const bevestig = [...document.querySelectorAll('dialog button')].find((b) => b.textContent === t('afdruk.tochAfdrukken'))!
    klik(bevestig)
    expect(print).toHaveBeenCalledTimes(1)
    expect(confirm).not.toHaveBeenCalled()
  })
  it('drukt niet af na annuleren', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    toon({ shared: true })
    klik(knop(t('afdruk.afdrukken')))
    klik([...document.querySelectorAll('dialog button')].find((b) => b.textContent === t('editor.annuleren'))!)
    expect(print).not.toHaveBeenCalled()
  })
  it('toont bij een versleutelde herkomst één venster met beide waarschuwingen', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const confirm = vi.spyOn(window, 'confirm')
    toon({ shared: true, versleuteld: true })
    klik(knop(t('afdruk.afdrukken')))
    expect(document.querySelectorAll('dialog')).toHaveLength(1)
    expect(document.querySelector('dialog')?.textContent).toContain(t('versleuteling.passphraseSavePlainConfirm'))
    expect(document.querySelector('dialog')?.textContent).toContain(t('afdruk.sharedBevestig'))
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('exporteren naar Word (#192)', () => {
  const docxKnop = () => knop(t('docx.knop'))
  const dialoogKnop = (tekst: string) => [...document.querySelectorAll('dialog button')].find((b) => b.textContent === tekst)!
  it('vraagt bij een versleutelde herkomst eerst een bevestiging en bouwt niets bij weigeren', () => {
    const confirm = vi.spyOn(window, 'confirm')
    vi.mocked(bouwDocx).mockClear()
    toon({ versleuteld: true })
    klik(docxKnop())
    expect(document.querySelector('dialog')?.textContent).toContain(t('versleuteling.passphraseSavePlainConfirm'))
    klik(dialoogKnop(t('editor.annuleren')))
    expect(bouwDocx).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })
  it('bouwt na "Toch exporteren" het bestand', async () => {
    vi.mocked(bouwDocx).mockClear()
    URL.createObjectURL = () => 'blob:test'
    URL.revokeObjectURL = () => {}
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    toon({ versleuteld: true })
    klik(docxKnop())
    klik(dialoogKnop(t('docx.tochExporteren')))
    expect(bouwDocx).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled(), { timeout: 20_000 })
  }, 30_000)
  it('koppelt de uitleg aan de knop met aria-describedby', () => {
    toon()
    const id = docxKnop().getAttribute('aria-describedby')!
    expect(document.getElementById(id)?.textContent).toBe(t('docx.uitleg'))
    expect(t('docx.uitleg')).toContain('Volgt de keuzes hierboven.')
  })
  it('maakt na bevestigen het bestand lokaal, zonder fetch of XMLHttpRequest', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const xhr = vi.fn()
    vi.stubGlobal('XMLHttpRequest', xhr)
    const maak = vi.fn(() => 'blob:test')
    URL.createObjectURL = maak
    URL.revokeObjectURL = () => {}
    const klikAnker = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    toon()
    klik(docxKnop())
    await vi.waitFor(() => expect(klikAnker).toHaveBeenCalledTimes(1))
    expect(maak).toHaveBeenCalledTimes(1)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
  })
  it.each([false, true])('volgt de vinkjes van het paneel (aangevinkt: %s, spec §5.3)', async (aanvinken) => {
    const blobs: Blob[] = []
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      blobs.push(b as Blob)
      return 'blob:test'
    })
    URL.revokeObjectURL = () => {}
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    toon()
    if (aanvinken) {
      klik(veld(t('afdruk.achternaam')))
      klik(veld(t('afdruk.contactgegevens')))
    }
    klik(docxKnop())
    await vi.waitFor(() => expect(blobs).toHaveLength(1), { timeout: 20_000 })
    const xml = strFromU8(unzipSync(new Uint8Array(await blobs[0]!.arrayBuffer()))['word/document.xml']!)
    const telefoons = plan.contacten.map((c) => c.telefoon).filter((x): x is string => !!x)
    expect(telefoons.length).toBeGreaterThan(0)
    for (const tel of telefoons) expect(xml.includes(tel)).toBe(aanvinken)
    expect(xml.includes(plan.kop.achternaam!)).toBe(aanvinken)
  }, 30_000)
  it('vraagt geen bevestiging bij een gewoon plan', () => {
    const confirm = vi.spyOn(window, 'confirm')
    URL.createObjectURL = () => 'blob:test'
    URL.revokeObjectURL = () => {}
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    toon()
    klik(docxKnop())
    expect(confirm).not.toHaveBeenCalled()
  })
  // #188 (spec §5.4, §11.4 test 13): in `shared` is de knop er weer, met eerst de waarschuwing over Downloads.
  it('in de modus shared: eerst de waarschuwing, Annuleren bouwt niets', () => {
    vi.mocked(bouwDocx).mockClear()
    const confirm = vi.spyOn(window, 'confirm')
    toon({ shared: true })
    klik(docxKnop())
    const dlg = document.querySelector('dialog')!
    expect(document.getElementById(dlg.getAttribute('aria-describedby')!)?.textContent).toBe(t('download.sharedTekst'))
    expect(document.getElementById(dlg.getAttribute('aria-labelledby')!)?.textContent).toBe(t('download.sharedTitel'))
    expect(dialoogKnop(t('download.tochDownloaden'))).toBeTruthy()
    klik(dialoogKnop(t('editor.annuleren')))
    expect(bouwDocx).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })
  it('in de modus shared: na "Toch downloaden" een download met de neutrale naam', async () => {
    vi.mocked(bouwDocx).mockClear()
    URL.createObjectURL = () => 'blob:test'
    URL.revokeObjectURL = () => {}
    const namen: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      namen.push(this.download)
    })
    toon({ shared: true })
    klik(docxKnop())
    klik(dialoogKnop(t('download.tochDownloaden')))
    await vi.waitFor(() => expect(namen).toEqual(['signaleringsplan.docx']), { timeout: 20_000 })
  }, 30_000)
  it('in de modus shared met een versleutelde herkomst: één venster met beide teksten', () => {
    vi.mocked(bouwDocx).mockClear()
    toon({ shared: true, versleuteld: true })
    klik(docxKnop())
    expect(document.querySelectorAll('dialog')).toHaveLength(1)
    const tekst = document.querySelector('dialog')!.textContent
    expect(tekst).toContain(t('versleuteling.passphraseSavePlainConfirm'))
    expect(tekst).toContain(t('download.sharedTekst'))
    klik(dialoogKnop(t('editor.annuleren')))
    expect(bouwDocx).not.toHaveBeenCalled()
  })
})
