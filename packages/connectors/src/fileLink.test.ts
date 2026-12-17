import { describe, expect, it } from 'vitest'
import { AbortError, ConflictError, NotFoundError, PermissionError, StorageError } from './errors'
import { activeLink, classifyFileError, type FileLink } from './fileLink'
import type { DocumentRef } from './types'

// #172: verhuisd uit Gezinsplan (fileStorage.ts). De app koppelt elke code aan haar eigen tekst;
// apps/gezinsplan/src/fileStorage.test.ts blijft die koppeling bewaken.

const ref: DocumentRef = { connector: 'file', id: 'h1', name: 'plan.binnenzak', etag: '1' }

describe('activeLink', () => {
  const link: FileLink = { ref, docId: 'doc-a' }
  it('alleen voor hetzelfde document en een bestaande handle', () => {
    expect(activeLink(link, 'doc-a', { hasHandle: () => true })).toBe(ref)
    expect(activeLink(link, 'doc-b', { hasHandle: () => true })).toBeNull()
    expect(activeLink(link, 'doc-a', { hasHandle: () => false })).toBeNull()
    expect(activeLink(null, 'doc-a', { hasHandle: () => true })).toBeNull()
  })
})

describe('classifyFileError', () => {
  it.each([
    [new AbortError(), 'geannuleerd'],
    [new ConflictError(), 'conflict'],
    [new NotFoundError(), 'weg'],
    [new PermissionError(), 'geen-toestemming'],
    [new StorageError('QuotaExceededError'), 'mislukt'],
    [new Error('Fictief kind Sam'), 'mislukt'],
    ['geen fout', 'mislukt'],
  ])('%s geeft %s', (error, code) => {
    expect(classifyFileError(error)).toBe(code)
  })
})
