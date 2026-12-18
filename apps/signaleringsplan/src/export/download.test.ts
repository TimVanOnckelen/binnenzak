import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LICENSE_SHARED_KEY } from '@binnenzak/core'
import { claimDownload, confirmDownload, downloadBlob, DownloadNotConfirmedError, type DownloadConfirmation } from './download'

/*
 * #188, ADR-0007 punt 3, spec §5.4: de ene downloadfunctie. In `shared` lukt een download zonder
 * bevestiging nooit (fail closed), en één bevestiging laat precies één download toe.
 */

let maak: ReturnType<typeof vi.fn<(b: Blob) => string>>
let klik: ReturnType<typeof vi.fn<() => void>>

beforeEach(() => {
  maak = vi.fn<(b: Blob) => string>(() => 'blob:test')
  URL.createObjectURL = maak as unknown as typeof URL.createObjectURL
  URL.revokeObjectURL = vi.fn()
  klik = vi.fn<() => void>()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(klik)
})

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

const blob = () => new Blob(['klare inhoud'])

describe('downloadBlob in de modus shared', () => {
  it('zonder bevestiging: een fout, en geen object-URL en geen klik', () => {
    expect(() => downloadBlob(blob(), 'signaleringsplan.docx', { shared: true })).toThrow(DownloadNotConfirmedError)
    expect(() => downloadBlob(blob(), 'signaleringsplan.docx', { shared: true, confirmation: null })).toThrow(DownloadNotConfirmedError)
    expect(maak).not.toHaveBeenCalled()
    expect(klik).not.toHaveBeenCalled()
    expect(document.querySelector('a[download]')).toBeNull()
  })

  it('een zelfgemaakt object telt niet als bevestiging', () => {
    const nep = Object.freeze({}) as DownloadConfirmation
    expect(() => downloadBlob(blob(), 'x.pdf', { shared: true, confirmation: nep })).toThrow(DownloadNotConfirmedError)
    expect(klik).not.toHaveBeenCalled()
  })

  it('één bevestiging laat precies één download toe; een tweede keer met dezelfde bevestiging faalt', () => {
    const c = confirmDownload()
    downloadBlob(blob(), 'signaleringsplan.docx', { shared: true, confirmation: c })
    expect(klik).toHaveBeenCalledTimes(1)
    expect(() => downloadBlob(blob(), 'signaleringsplan.docx', { shared: true, confirmation: c })).toThrow(DownloadNotConfirmedError)
    expect(klik).toHaveBeenCalledTimes(1)
    expect(maak).toHaveBeenCalledTimes(1)
  })

  it('twee bevestigingen, twee downloads', () => {
    downloadBlob(blob(), 'a.pdf', { shared: true, confirmation: confirmDownload() })
    downloadBlob(blob(), 'b.pdf', { shared: true, confirmation: confirmDownload() })
    expect(klik).toHaveBeenCalledTimes(2)
  })

  it('vergeet de oproeper `shared`, dan geldt toch de licentiemarkering van dit tabblad (alleen strenger)', () => {
    sessionStorage.setItem(LICENSE_SHARED_KEY, '1')
    expect(() => downloadBlob(blob(), 'signaleringsplan.docx')).toThrow(DownloadNotConfirmedError)
    expect(() => downloadBlob(blob(), 'signaleringsplan.docx', { shared: false })).toThrow(DownloadNotConfirmedError)
    expect(klik).not.toHaveBeenCalled()
    downloadBlob(blob(), 'signaleringsplan.docx', { confirmation: confirmDownload() })
    expect(klik).toHaveBeenCalledTimes(1)
  })
})

describe('downloadBlob in de modus personal', () => {
  it('zonder bevestiging gewoon een download', () => {
    downloadBlob(blob(), 'signaleringsplan.docx', { shared: false })
    downloadBlob(blob(), 'signaleringsplan.docx')
    expect(klik).toHaveBeenCalledTimes(2)
  })

  it('een meegegeven bevestiging wordt ook hier verbruikt', () => {
    const c = confirmDownload()
    downloadBlob(blob(), 'signaleringsplan.docx', { confirmation: c })
    expect(claimDownload(c)).toBe(false)
  })
})

describe('claimDownload', () => {
  it('geeft true precies één keer per bevestiging, en false zonder', () => {
    const c = confirmDownload()
    expect(claimDownload(c)).toBe(true)
    expect(claimDownload(c)).toBe(false)
    expect(claimDownload(undefined)).toBe(false)
    expect(claimDownload(null)).toBe(false)
  })
})
