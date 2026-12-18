import { describe, expect, it } from 'vitest'
import { DIAGNOSE_APP_NAMES, DIAGNOSE_EXTRA_FIELDS, KNOWN_ERROR_CODES, MAX_REPORT_BYTES, buildDiagnose, safeCode, type DiagnoseInput } from './diagnose'

// #174, B-16, ADR-0001: het rapport heeft een vaste set velden zonder inhoud. Een app kan er alleen
// velden uit de toegelaten lijst aan toevoegen, met waarden uit een vaste lijst. Fictieve gegevens.

const basis: DiagnoseInput = {
  appName: 'Gezinsplan',
  version: '1.2.3',
  build: 'abcdef12',
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36',
  connector: 'indexeddb',
  license: { kind: 'gratis' },
  deviceMode: 'personal',
  prf: null,
  fileSystemAccess: false,
  errors: [],
  now: new Date('2026-12-17T10:00:00Z'),
}

describe('buildDiagnose in @binnenzak/core', () => {
  it('maakt een rapport met de vaste velden en de naam van de app', () => {
    const rapport = buildDiagnose(basis)
    expect(rapport.split('\n')[0]).toBe('Gezinsplan diagnose (zonder inhoud)')
    expect(rapport).toContain('Browser: Chrome 130')
    expect(rapport).toContain('Toestelmodus: personal')
    expect(new TextEncoder().encode(rapport).length).toBeLessThan(MAX_REPORT_BYTES)
  })

  it('neemt geen velden uit een payload over, ook niet als een app dat probeert', () => {
    const geheim = 'Jarne Peeters, jarne@voorbeeld.example, Kerkstraat 1'
    const poging = {
      ...basis,
      // Een app die er toch iets in probeert te stoppen: onbekende velden, een payload, vrije tekst.
      title: geheim,
      payload: { naam: geheim },
      extra: { naam: geheim, titel: geheim, payload: { naam: geheim }, thema: geheim, taal: geheim, schermgrootte: 'groot', aanraken: 1 },
    } as unknown as DiagnoseInput
    const rapport = buildDiagnose(poging)
    expect(rapport).not.toContain('Jarne')
    expect(rapport).not.toContain('voorbeeld.example')
    expect(rapport).not.toContain('Kerkstraat')
    expect(rapport).not.toContain('payload')
    // Toegelaten velden met een waarde buiten de lijst worden `onbekend`; onbekende velden verdwijnen.
    expect(rapport).toContain('Thema: onbekend')
    expect(rapport).toContain('Taal: onbekend')
    expect(rapport).toContain('Schermgrootte: onbekend')
    expect(rapport).toContain('Aanraken: onbekend')
    expect(rapport).not.toMatch(/naam|titel/i)
  })

  it('neemt een toegelaten veld met een toegelaten waarde wel op', () => {
    const rapport = buildDiagnose({ ...basis, extra: { thema: 'donker', taal: 'nl-BE' } })
    expect(rapport).toContain('Thema: donker')
    expect(rapport).toContain('Taal: nl-BE')
    expect(rapport).not.toContain('Schermgrootte')
  })

  it('heeft alleen waarden zonder vrije tekst in de toegelaten lijst', () => {
    for (const { values } of Object.values(DIAGNOSE_EXTRA_FIELDS)) {
      for (const v of values) expect(v).toMatch(/^[A-Za-z-]{2,12}$/)
    }
  })

  it('maakt van een naam van de app buiten de vaste lijst `binnenzak`, ook een gewone naam', () => {
    for (const appName of ['Jarne Peeters', 'Jan <b>\nPeeters', 'Testapp']) {
      const rapport = buildDiagnose({ ...basis, appName } as unknown as DiagnoseInput)
      expect(rapport.split('\n')[0]).toBe('binnenzak diagnose (zonder inhoud)')
      expect(rapport.split('\n')).toHaveLength(buildDiagnose(basis).split('\n').length)
    }
  })

  it('laat via geen enkel veld inhoud door, ook niet via een cast of een JS-aanroeper', () => {
    const geheim = 'Jarne Peeters'
    const poging = {
      ...basis,
      appName: geheim,
      version: geheim,
      build: geheim,
      userAgent: geheim,
      connector: geheim,
      deviceMode: geheim,
      prf: geheim,
      fileSystemAccess: geheim,
      license: { kind: 'organisatie', state: geheim, reason: geheim },
      errors: [
        { code: 'Error', at: geheim },
        { code: geheim, at: '2026-12-17T10:00:00Z' },
        { code: 'Error', at: '2026-12-17T10:00:00Z Jarne' },
        { code: 'Error', at: { toString: () => geheim } },
        null,
      ],
      now: geheim,
    } as unknown as DiagnoseInput
    const rapport = buildDiagnose(poging)
    expect(rapport).not.toMatch(/Jarne|Peeters/)
    expect(rapport).toContain('Connector: onbekend')
    expect(rapport).toContain('Toestelmodus: onbekend')
    expect(rapport).toContain('App: onbekend, build onbekend')
    expect(rapport).toContain('Licentie: organisatie, onbekend (onbekend)')
    expect(rapport).toContain('  onbekend Error')
    expect(rapport).toContain('  2026-12-17T10:00:00Z onbekend')
    expect(buildDiagnose({ ...basis, license: { kind: geheim } } as unknown as DiagnoseInput)).toContain('Licentie: onbekend')
  })

  it('laat geldige waarden in de vaste velden ongemoeid', () => {
    const rapport = buildDiagnose({
      ...basis,
      version: '1.2.3-rc.1',
      connector: 'indexeddb+bestand',
      deviceMode: 'shared',
      prf: true,
      errors: [{ code: 'QuotaExceededError', at: '2026-12-17T09:59:00Z' }],
    })
    expect(rapport).toContain('App: 1.2.3-rc.1, build abcdef12')
    expect(rapport).toContain('Connector: indexeddb+bestand')
    expect(rapport).toContain('Toestelmodus: shared')
    expect(rapport).toContain('Passkey-PRF: ja')
    expect(rapport).toContain('  2026-12-17T09:59:00Z QuotaExceededError')
  })

  it('kent de naam Signaleringsplan in de kop (#178), maar geen vrije naam', () => {
    const rapport = buildDiagnose({ ...basis, appName: 'Signaleringsplan' })
    expect(rapport.split('\n')[0]).toBe('Signaleringsplan diagnose (zonder inhoud)')
    expect(DIAGNOSE_APP_NAMES).toEqual(['Gezinsplan', 'Signaleringsplan', 'binnenzak'])
  })

  it('kent elke foutcode van spec signaleringsplan.md §8 en §9 (#178)', () => {
    const codes = ['andere-app', 'ongeldig', 'nieuwere-payload', 'te-groot', 'geen-json', 'geen-envelop', 'nieuwere-envelop', 'versleuteld', 'docx-te-groot', 'docx-ongeldig', 'docx-leeg']
    for (const code of codes) expect(KNOWN_ERROR_CODES.has(code), code).toBe(true)
    for (const code of codes) expect(safeCode(code)).toBe(code)
    // Een code met letters en streepjes die niet in de lijst staat, blijft `onbekend`.
    expect(safeCode('docx-jarne-peeters')).toBe('onbekend')
  })
})
