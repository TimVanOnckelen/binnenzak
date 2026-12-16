import { describe, expect, it } from 'vitest'
import { AbortError, ConflictError, NotFoundError, PermissionError, StorageError } from '@binnenzak/connectors'
import { FormatError } from '@binnenzak/core'
import { fixture } from '../../../packages/core/src/testkit'
import { openText } from './format/gezinsplan'
import { activeLink, canLinkOpenedFile, openFileErrorText, saveFileErrorNotice } from './fileStorage'
import { textFileConflict, textOpenFailed, textSaveFileFailed } from './components/texts'

describe('bestanden openen en bewaren (#11)', () => {
  it('annuleren van een kiezer is geen fout', () => {
    expect(saveFileErrorNotice(new AbortError())).toBeNull()
    expect(openFileErrorText(new AbortError())).toBeNull()
  })

  it('conflict, verdwenen bestand of geen toestemming: aanbieden om als nieuw bestand te bewaren', () => {
    expect(saveFileErrorNotice(new ConflictError())).toEqual({ text: textFileConflict(), offerSaveAsNew: true })
    expect(saveFileErrorNotice(new NotFoundError())?.offerSaveAsNew).toBe(true)
    expect(saveFileErrorNotice(new PermissionError())?.offerSaveAsNew).toBe(true)
    expect(saveFileErrorNotice(new StorageError('QuotaExceededError'))).toEqual({ text: textSaveFileFailed(), offerSaveAsNew: false })
  })

  it('een FormatError bij openen krijgt de vaste tekst per code, anders een algemene tekst', () => {
    expect(openFileErrorText(new FormatError('te-groot'))).toBe('Dit bestand is te groot om te openen.')
    expect(openFileErrorText(new PermissionError())).toBe(textOpenFailed())
  })

  it('alleen een .binnenzak-document van deze versie wordt aan zijn bestand gekoppeld', () => {
    const doc = fixture('geldig/plan-v4.binnenzak').text
    expect(canLinkOpenedFile(doc, openText(doc))).toBe(true)
    // Een v2- of v3-bestand migreert naar 4 (#130, #158) en wordt dus eenmalig niet gekoppeld
    // (mindmap-bewerken.md §3.4): terugschrijven zou het voor een oudere app alleen-lezen maken.
    for (const name of ['geldig/plan-v2.binnenzak', 'geldig/plan-v3.binnenzak', 'geldig/sjabloon.binnenzak', 'toekomst/schema-99.binnenzak', 'import/plan.gpl']) {
      const text = fixture(name).text
      expect(canLinkOpenedFile(text, openText(text)), name).toBe(false)
    }
  })

  it('de koppeling geldt alleen voor hetzelfde document en zolang de handle bestaat', () => {
    const ref = { connector: 'file' as const, id: 'h', name: 'a.binnenzak', etag: '1:1' }
    const has = { hasHandle: () => true }
    expect(activeLink({ ref, docId: 'd' }, 'd', has)).toBe(ref)
    expect(activeLink({ ref, docId: 'd' }, 'ander', has)).toBeNull()
    expect(activeLink({ ref, docId: 'd' }, 'd', { hasHandle: () => false })).toBeNull()
    expect(activeLink(null, 'd', has)).toBeNull()
  })
})
