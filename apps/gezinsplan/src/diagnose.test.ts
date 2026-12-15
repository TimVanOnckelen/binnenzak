import { beforeEach, describe, expect, it } from 'vitest'
import { errorName, reportError } from './format/storageMigration'
import {
  MAX_ERROR_CODES,
  MAX_REPORT_BYTES,
  buildDiagnose,
  clearRecordedErrors,
  describeBrowser,
  recentErrors,
  recordErrorCode,
  safeCode,
  type DiagnoseInput,
} from './diagnose'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const base = (extra: Partial<DiagnoseInput> = {}): DiagnoseInput => ({
  version: '1.2.3',
  build: 'abcdef12',
  userAgent: UA,
  connector: 'indexeddb',
  license: { kind: 'organisatie', state: 'grace' },
  deviceMode: 'personal',
  prf: true,
  fileSystemAccess: true,
  errors: [],
  now: new Date('2026-12-15T10:00:00Z'),
  ...extra,
})

beforeEach(() => clearRecordedErrors())

describe('diagnoserapport (#30, B-16)', () => {
  it('bevat de verwachte technische velden', () => {
    const r = buildDiagnose(base())
    expect(r).toContain('App: 1.2.3, build abcdef12')
    expect(r).toContain('Browser: Chrome 131')
    expect(r).toContain('Besturingssysteem: Windows')
    expect(r).toContain('Connector: indexeddb')
    expect(r).toContain('Licentie: organisatie, grace')
    expect(r).toContain('Toestelmodus: personal')
    expect(r).toContain('Passkey-PRF: ja')
    expect(r).toContain('File System Access: ja')
    expect(r).not.toContain('Mozilla')
  })

  it('bevat geen inhoud, namen of e-mailadressen, ook niet als die in een fout zaten', () => {
    // Een fout met inhoud in naam en boodschap: alleen een code mag door.
    const gemeen = Object.assign(new Error('Jan Peeters, jan@voorbeeld.be, Sofie'), { name: 'Sofie Janssens' })
    reportError(gemeen)
    reportError(Object.assign(new Error('x'), { name: 'QuotaExceededError' }))
    recordErrorCode('plan: Mira heeft angst')
    recordErrorCode('mira@voorbeeld.be')
    const r = buildDiagnose(base({ errors: recentErrors() }))
    for (const verboden of ['Jan', 'Peeters', 'Sofie', 'Janssens', 'jan@', '@', 'Mira', 'angst', 'voorbeeld']) {
      expect(r).not.toContain(verboden)
    }
    expect(r).toContain('QuotaExceededError')
    expect(r).toContain('onbekend')
  })

  it('errorName is puur en reportError legt een fout precies één keer vast', () => {
    clearRecordedErrors()
    const fout = Object.assign(new Error('x'), { name: 'QuotaExceededError' })
    errorName(fout)
    errorName(fout)
    expect(recentErrors()).toHaveLength(0)
    reportError(fout)
    expect(recentErrors()).toHaveLength(1)
  })

  it('toont onbekend als de build-hash geen hash is, en nooit een verzonnen hash', () => {
    expect(buildDiagnose(base({ build: 'onbekend' }))).toContain('build onbekend')
    expect(buildDiagnose(base({ build: 'onbekend' }))).not.toContain('beed')
    expect(buildDiagnose(base({ build: 'abcdef12' }))).toContain('build abcdef12')
  })

  it('bevat geen veldnamen uit het plan', () => {
    const r = buildDiagnose(base({ errors: [{ code: 'title', at: '2026-12-15T10:00:00Z' }] }))
    // Een code die toevallig een veldnaam is, is nog altijd een code; maar de rapportkoppen
    // zelf bevatten geen planvelden.
    const koppen = r.split('\n').filter((l) => !l.startsWith('  '))
    for (const veld of ['titel', 'naam', 'notities', 'opmerking', 'bubble', 'kind', 'cliënt']) {
      expect(koppen.join('\n').toLowerCase()).not.toContain(veld)
    }
  })

  it('bewaart hooguit de laatste 20 foutcodes, met tijdstip', () => {
    for (let i = 0; i < 30; i++) recordErrorCode(`Fout${String.fromCharCode(65 + (i % 26))}`, new Date(Date.UTC(2026, 11, 15, 10, i)))
    expect(recentErrors()).toHaveLength(MAX_ERROR_CODES)
    expect(recentErrors()[0].at).toBe('2026-12-15T10:10:00Z')
    const r = buildDiagnose(base({ errors: recentErrors() }))
    expect(r).toContain('Laatste fouten (20):')
    expect(r).toContain('2026-12-15T10:29:00Z')
  })

  it('is leesbaar en compact (< 2 kB), ook met 20 fouten en lange invoer', () => {
    const lang = 'x'.repeat(5000)
    const errors = Array.from({ length: 50 }, (_, i) => ({ code: lang, at: `2026-12-15T10:${String(i % 60).padStart(2, '0')}:00Z` }))
    const r = buildDiagnose(base({ errors, version: lang, build: lang, userAgent: lang }))
    expect(new TextEncoder().encode(r).length).toBeLessThan(MAX_REPORT_BYTES)
    expect(buildDiagnose(base({ license: { kind: 'gratis' }, deviceMode: 'shared', prf: null, fileSystemAccess: false }))).toContain('PRF: onbekend')
  })

  it('maakt van alles wat niet op een code lijkt `onbekend`', () => {
    expect(safeCode('QuotaExceededError')).toBe('QuotaExceededError')
    expect(safeCode('sleutel-kwijt')).toBe('sleutel-kwijt')
    expect(safeCode('met spatie')).toBe('onbekend')
    expect(safeCode(42)).toBe('onbekend')
  })

  it('herkent browser en OS grof', () => {
    expect(describeBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/17.2 Safari/605')).toEqual({ browser: 'Safari 17', os: 'macOS' })
    expect(describeBrowser('???')).toEqual({ browser: 'onbekend', os: 'onbekend' })
  })
})
