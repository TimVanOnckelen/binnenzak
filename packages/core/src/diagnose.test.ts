import { describe, expect, it } from 'vitest'
import { DIAGNOSE_EXTRA_FIELDS, MAX_REPORT_BYTES, buildDiagnose, type DiagnoseInput } from './diagnose'

// #174, B-16, ADR-0001: het rapport heeft een vaste set velden zonder inhoud. Een app kan er alleen
// velden uit de toegelaten lijst aan toevoegen, met waarden uit een vaste lijst. Fictieve gegevens.

const basis: DiagnoseInput = {
  appName: 'Testapp',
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
    expect(rapport.split('\n')[0]).toBe('Testapp diagnose (zonder inhoud)')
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

  it('maakt van een naam van de app met vreemde tekens een veilige kop', () => {
    const rapport = buildDiagnose({ ...basis, appName: 'Jan <b>\nPeeters' })
    expect(rapport.split('\n')[0]).not.toMatch(/[<>]/)
    expect(rapport.split('\n')).toHaveLength(buildDiagnose(basis).split('\n').length)
  })
})
