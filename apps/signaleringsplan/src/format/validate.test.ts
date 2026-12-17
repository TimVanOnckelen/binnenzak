import { describe, expect, it } from 'vitest'
import { ajvValidate, fixture, signaleringsplanFixturesIn } from '../../../../packages/core/src/testkit'
import { hasUniqueIds, isCalendarDate, isValidPayloadV1 } from './validate'
import { normalizePayloadView } from './signaleringsplan'
import { SCHEMA_LIMITS } from './types'

/*
 * Spec signaleringsplan.md §11.2 punt 1: Ajv en de runtime-validatie zijn het eens over elke
 * fixture en over gemuteerde payloads. Een onbekende `view` valt eerst weg, met dezelfde functie
 * als de lezer (§3.3).
 */

type Obj = Record<string, unknown>
const parse = (text: string) => JSON.parse(text) as Obj
const ajv = (p: unknown) => ajvValidate.signaleringsplanV1(p)
const viewWeg = (p: unknown) => (p !== null && typeof p === 'object' && !Array.isArray(p) ? normalizePayloadView(p as Obj) : p)

/**
 * Wat JSON Schema niet kan uitdrukken, en dus de enige fixtures waarover Ajv en de lezer het
 * oneens mogen zijn: Ajv zegt "geldig", hasUniqueIds zegt nee (spec §4.1). Zo wordt "Schema
 * ongeldig" in §11.1 voor deze fixtures preciezer: het schema is geldig, de lezer weigert. De
 * kalenderdatum staat niet op deze lijst: die zit in het patroon van het schema zelf.
 */
const ALLEEN_DE_LEZER_WEIGERT = new Set(['signaleringsplan/ongeldig/dubbele-id.binnenzak', 'signaleringsplan/ongeldig/dubbele-id-kop-en-contact.binnenzak'])

const onversleuteld = (sub: Parameters<typeof signaleringsplanFixturesIn>[0]) =>
  signaleringsplanFixturesIn(sub)
    .map((f) => [f.name, parse(f.text)] as const)
    .filter(([, env]) => env.encryption === null)

describe('Ajv en de runtime-validatie zijn het eens over elke fixture (§11.2 punt 1)', () => {
  it('er zijn fixtures in elke groep', () => {
    for (const g of ['geldig', 'ongeldig', 'toekomst', 'andere-app'] as const) expect(signaleringsplanFixturesIn(g).length, g).toBeGreaterThan(0)
  })

  it.each(onversleuteld('geldig'))('geldig: %s', (_, env) => {
    const p = viewWeg(env.payload)
    expect(ajv(p)).toBe(true)
    expect(isValidPayloadV1(p)).toBe(true)
    expect(hasUniqueIds(p)).toBe(true)
  })

  it.each(onversleuteld('ongeldig'))('ongeldig: %s', (name, env) => {
    const p = viewWeg(env.payload)
    if (ALLEEN_DE_LEZER_WEIGERT.has(name)) {
      expect(ajv(p)).toBe(true)
      expect(isValidPayloadV1(p)).toBe(true)
      expect(hasUniqueIds(p)).toBe(false)
      return
    }
    expect(ajv(p)).toBe(false)
    expect(isValidPayloadV1(p)).toBe(false)
    expect(hasUniqueIds(p)).toBe(false)
  })

  it.each(onversleuteld('toekomst'))('toekomst (zelfde oordeel, ook al is het v1-schema): %s', (_, env) => {
    const p = viewWeg(env.payload)
    expect(isValidPayloadV1(p)).toBe(ajv(p))
  })

  it('de envelop van elke fixture is geldig, ook van de ongeldige payloads', () => {
    for (const sub of ['geldig', 'ongeldig', 'toekomst', 'andere-app'] as const) {
      for (const f of signaleringsplanFixturesIn(sub)) expect(ajvValidate.envelope(parse(f.text)), f.name).toBe(true)
    }
  })

  it('een onbekende view is zonder normalisatie ongeldig, met normalisatie geldig', () => {
    for (const naam of ['hoofdletter', 'kaart', 'null', 'getal']) {
      const p = parse(fixture(`signaleringsplan/geldig/view-onbekend-${naam}.binnenzak`).text).payload
      expect(ajv(p), naam).toBe(false)
      expect(isValidPayloadV1(p), naam).toBe(false)
      expect(normalizePayloadView(p as Obj)).not.toHaveProperty('view')
    }
  })
})

describe('Ajv en de runtime-validatie zijn het eens over gemuteerde payloads', () => {
  const base = parse(fixture('signaleringsplan/geldig/volledig.binnenzak').text).payload as Obj
  type P = Obj & { kop: Obj; fasen: (Obj & Record<'signalen' | 'doen' | 'nietDoen' | 'triggers', Obj[]>)[]; contacten: Obj[] }
  const p = (f: (c: P) => void): P => {
    const c = structuredClone(base) as P
    f(c)
    return c
  }
  const fase = (i: number): Obj => ({ id: `5c000000-0000-4000-8000-${String(i).padStart(12, '0')}`, naam: '', toon: 'grijs', signalen: [], doen: [], nietDoen: [], triggers: [] })
  const item = (i: number, html = '<p>x</p>'): Obj => ({ id: `5c000001-0000-4000-8000-${String(i).padStart(12, '0')}`, html })
  const uuid = (i: number) => `5c000002-0000-4000-8000-${String(i).padStart(12, '0')}`
  const emoji600 = '😀'.repeat(600)

  // [omschrijving, payload, verwacht oordeel]: het verwachte oordeel staat erbij, zodat een test die
  // alleen "eens" controleert niet stil kan slagen als beide het verkeerd hebben.
  const varianten: [string, unknown, boolean][] = [
    ['null', null, false],
    ['getal', 1, false],
    ['lijst', [], false],
    ['leeg object', {}, false],
    ['ongewijzigd', p(() => {}), true],
    ['toon met hoofdletter', p((c) => { c.fasen[0].toon = 'Groen' }), false],
    ['toon geen string', p((c) => { c.fasen[0].toon = 1 }), false],
    ['view met hoofdletter', p((c) => { c.view = 'Bord' }), false],
    ['view leesversie', p((c) => { c.view = 'leesversie' }), true],
    ['view ontbreekt', p((c) => { delete c.view }), true],
    ['item.html 600 tekens', p((c) => { c.fasen[0].doen[0].html = `<p>${'a'.repeat(593)}</p>` }), true],
    ['item.html 601 tekens', p((c) => { c.fasen[0].doen[0].html = `<p>${'a'.repeat(594)}</p>` }), false],
    ['item.html 600 emoji (600 codepunten, 1200 UTF-16-eenheden)', p((c) => { c.fasen[0].doen[0].html = emoji600 }), true],
    ['item.html 601 emoji', p((c) => { c.fasen[0].doen[0].html = `${emoji600}😀` }), false],
    ['\\n in item.html', p((c) => { c.fasen[0].doen[0].html = '<p>a\nb</p>' }), false],
    ['\\r in item.html', p((c) => { c.fasen[0].doen[0].html = '<p>a\rb</p>' }), false],
    ['\\t in item.html', p((c) => { c.fasen[0].doen[0].html = '<p>a\tb</p>' }), false],
    ['U+007F in item.html', p((c) => { c.fasen[0].doen[0].html = '<p>a\u007Fb</p>' }), false],
    ['U+0080 in item.html (geen besturingsteken van §3.3)', p((c) => { c.fasen[0].doen[0].html = '<p>a\u0080b</p>' }), true],
    ['\\n in omschrijving', p((c) => { c.fasen[0].omschrijving = 'a\nb' }), true],
    ['\\r in omschrijving', p((c) => { c.fasen[0].omschrijving = 'a\rb' }), false],
    ['\\n in wanneer', p((c) => { c.contacten[0].wanneer = 'a\nb' }), true],
    ['\\n in fasenaam', p((c) => { c.fasen[0].naam = 'a\nb' }), false],
    ['\\n in rol', p((c) => { c.contacten[0].rol = 'a\nb' }), false],
    ['item.html ontbreekt', p((c) => { delete c.fasen[0].doen[0].html }), false],
    ['item.html getal', p((c) => { c.fasen[0].doen[0].html = 1 }), false],
    ['item.html null', p((c) => { c.fasen[0].doen[0].html = null }), false],
    ['0 fasen', p((c) => { c.fasen = [] }), false],
    ['12 fasen', p((c) => { while (c.fasen.length < 12) c.fasen.push(fase(c.fasen.length) as never) }), true],
    ['13 fasen', p((c) => { while (c.fasen.length < 13) c.fasen.push(fase(c.fasen.length) as never) }), false],
    ['40 items', p((c) => { while (c.fasen[0].signalen.length < 40) c.fasen[0].signalen.push(item(c.fasen[0].signalen.length)) }), true],
    ['41 items', p((c) => { while (c.fasen[0].signalen.length < 41) c.fasen[0].signalen.push(item(c.fasen[0].signalen.length)) }), false],
    ['lijst is object', p((c) => { c.fasen[0].triggers = {} as never }), false],
    ['lijst ontbreekt', p((c) => { delete (c.fasen[0] as Obj).triggers }), false],
    ['fasenaam 40', p((c) => { c.fasen[0].naam = 'n'.repeat(40) }), true],
    ['fasenaam 41', p((c) => { c.fasen[0].naam = 'n'.repeat(41) }), false],
    ['fasenaam leeg', p((c) => { c.fasen[0].naam = '' }), true],
    ['omschrijving 200', p((c) => { c.fasen[0].omschrijving = 'o'.repeat(200) }), true],
    ['omschrijving 201', p((c) => { c.fasen[0].omschrijving = 'o'.repeat(201) }), false],
    ['voornaam 60', p((c) => { c.kop.voornaam = 'v'.repeat(60) }), true],
    ['voornaam 61', p((c) => { c.kop.voornaam = 'v'.repeat(61) }), false],
    ['voornaam ontbreekt', p((c) => { delete c.kop.voornaam }), false],
    ['achternaam 81', p((c) => { c.kop.achternaam = 'a'.repeat(81) }), false],
    ['achternaam null', p((c) => { c.kop.achternaam = null }), false],
    ['opgesteldDoor 120', p((c) => { c.kop.opgesteldDoor = 'o'.repeat(120) }), true],
    ['opgesteldDoor 121', p((c) => { c.kop.opgesteldDoor = 'o'.repeat(121) }), false],
    ['kop.id geen UUID', p((c) => { c.kop.id = 'kop-1' }), false],
    ['kop.id met hoofdletters', p((c) => { c.kop.id = String(c.kop.id).toUpperCase() }), false],
    ['datum null', p((c) => { c.kop.opgesteldOp = null }), true],
    ['datum 2024-02-29', p((c) => { c.kop.opgesteldOp = '2024-02-29' }), true],
    ['datum 2026-02-29', p((c) => { c.kop.opgesteldOp = '2026-02-29' }), false],
    ['datum met tijd', p((c) => { c.kop.opgesteldOp = '2026-12-16T00:00:00Z' }), false],
    ['datum leeg', p((c) => { c.kop.evaluatieOp = '' }), false],
    ['datum getal', p((c) => { c.kop.evaluatieOp = 20261216 }), false],
    ['foto png', p((c) => { c.kop.foto = 'data:image/png;base64,AAAA' }), true],
    ['foto jpeg', p((c) => { c.kop.foto = 'data:image/jpeg;base64,AA==' }), true],
    ['foto webp', p((c) => { c.kop.foto = 'data:image/webp;base64,' }), true],
    ['foto jpg (geen MIME-type)', p((c) => { c.kop.foto = 'data:image/jpg;base64,AAAA' }), false],
    ['foto gif', p((c) => { c.kop.foto = 'data:image/gif;base64,AAAA' }), false],
    ['foto svg', p((c) => { c.kop.foto = 'data:image/svg+xml;base64,AAAA' }), false],
    ['foto hoofdletters', p((c) => { c.kop.foto = 'DATA:IMAGE/PNG;base64,AAAA' }), false],
    ['foto met witruimte', p((c) => { c.kop.foto = 'data:image/png;base64,AA AA' }), false],
    ['foto met drie =', p((c) => { c.kop.foto = 'data:image/png;base64,AA===' }), false],
    ['foto https', p((c) => { c.kop.foto = 'https://tracker.example/f.png' }), false],
    ['foto leeg', p((c) => { c.kop.foto = '' }), false],
    ['telefoon 30', p((c) => { c.contacten[0].telefoon = '0'.repeat(30) }), true],
    ['telefoon 31', p((c) => { c.contacten[0].telefoon = '0'.repeat(31) }), false],
    ['telefoon met letters', p((c) => { c.contacten[0].telefoon = 'tel:0470' }), false],
    ['telefoon met alle toegelaten tekens', p((c) => { c.contacten[0].telefoon = '+32 (0)470/00.00-00' }), true],
    ['telefoon leeg', p((c) => { c.contacten[0].telefoon = '' }), true],
    ['rol 81', p((c) => { c.contacten[0].rol = 'r'.repeat(81) }), false],
    ['wanneer 201', p((c) => { c.contacten[0].wanneer = 'w'.repeat(201) }), false],
    ['faseIds ontbreekt', p((c) => { delete c.contacten[0].faseIds }), false],
    ['faseIds 12', p((c) => { c.contacten[0].faseIds = Array.from({ length: 12 }, (_, i) => uuid(i)) }), true],
    ['faseIds 13', p((c) => { c.contacten[0].faseIds = Array.from({ length: 13 }, (_, i) => uuid(i)) }), false],
    ['faseIds dubbel', p((c) => { c.contacten[0].faseIds = [uuid(1), uuid(1)] }), false],
    ['faseIds verweesd', p((c) => { c.contacten[0].faseIds = [uuid(1)] }), true],
    ['faseIds geen UUID', p((c) => { c.contacten[0].faseIds = ['rood'] }), false],
    ['41 contactpersonen', p((c) => { while (c.contacten.length < 41) c.contacten.push({ id: uuid(100 + c.contacten.length), rol: '', faseIds: [] }) }), false],
    ['40 contactpersonen', p((c) => { while (c.contacten.length < 40) c.contacten.push({ id: uuid(100 + c.contacten.length), rol: '', faseIds: [] }) }), true],
    ['contacten is object', p((c) => { c.contacten = {} as never }), false],
    ['onbekend veld op elk niveau', p((c) => { c.x = 1; c.kop.x = 1; c.fasen[0].x = 1; c.fasen[0].doen[0].x = 1; c.contacten[0].x = 1 }), true],
    ['eenzaam surrogaat in een naam (één codepunt)', p((c) => { c.kop.voornaam = 'a\uD800' }), true],
  ]

  it.each(varianten)('%s', (_, v, verwacht) => {
    expect(ajv(v)).toBe(verwacht)
    expect(isValidPayloadV1(v)).toBe(verwacht)
  })

  it('__proto__ telt niet als veld: kop "via het prototype" is ontbrekend', () => {
    const tekst = JSON.stringify(base).replace('"kop":', '"__proto__":')
    const v = JSON.parse(tekst)
    expect(Object.getPrototypeOf(v)).toBe(Object.prototype)
    expect(ajv(v)).toBe(false)
    expect(isValidPayloadV1(v)).toBe(false)
    // Een eigen sleutel __proto__ náást de bekende velden is een onbekend veld: geldig.
    const naast = JSON.parse(JSON.stringify(base).replace('"kop":', '"__proto__":{"kop":1},"kop":'))
    expect(ajv(naast)).toBe(true)
    expect(isValidPayloadV1(naast)).toBe(true)
    expect(({} as Obj).kop).toBeUndefined()
  })

  it('de schemalimieten in types.ts zijn die van het schema', () => {
    const s = ajvValidate.signaleringsplanV1.schema as { properties: Obj; $defs: Record<string, { properties: Record<string, Obj>; maxItems?: number }> }
    const fasen = s.properties.fasen as Obj
    expect([fasen.minItems, fasen.maxItems]).toEqual([SCHEMA_LIMITS.fasenMin, SCHEMA_LIMITS.fasenMax])
    expect((s.properties.contacten as Obj).maxItems).toBe(SCHEMA_LIMITS.contacten)
    expect(s.$defs.lijst.maxItems).toBe(SCHEMA_LIMITS.itemsPerLijst)
    expect(s.$defs.item.properties.html.maxLength).toBe(SCHEMA_LIMITS.itemHtml)
    expect(s.$defs.kop.properties.voornaam.maxLength).toBe(SCHEMA_LIMITS.voornaam)
    expect(s.$defs.kop.properties.achternaam.maxLength).toBe(SCHEMA_LIMITS.achternaam)
    expect(s.$defs.kop.properties.opgesteldDoor.maxLength).toBe(SCHEMA_LIMITS.opgesteldDoor)
    expect(s.$defs.fase.properties.naam.maxLength).toBe(SCHEMA_LIMITS.faseNaam)
    expect(s.$defs.fase.properties.omschrijving.maxLength).toBe(SCHEMA_LIMITS.omschrijving)
    expect(s.$defs.contact.properties.rol.maxLength).toBe(SCHEMA_LIMITS.rol)
    expect(s.$defs.contact.properties.naam.maxLength).toBe(SCHEMA_LIMITS.naam)
    expect(s.$defs.contact.properties.telefoon.maxLength).toBe(SCHEMA_LIMITS.telefoon)
    expect(s.$defs.contact.properties.wanneer.maxLength).toBe(SCHEMA_LIMITS.wanneer)
    expect(s.$defs.contact.properties.faseIds.maxItems).toBe(SCHEMA_LIMITS.faseIdsPerContact)
  })

  it('het schema zet nergens additionalProperties: false en vermeldt CC-BY-4.0 (§3.5, §3.9)', () => {
    const tekst = JSON.stringify(ajvValidate.signaleringsplanV1.schema)
    expect(tekst).not.toContain('"additionalProperties":')
    const s = ajvValidate.signaleringsplanV1.schema as Obj
    expect(s.$id).toBe('urn:binnenzak:schema:signaleringsplan:payload:v1')
    expect(s.$comment).toContain('CC-BY-4.0')
  })
})

describe('kalenderdatum (risico 2, optie a: in het patroon van het schema)', () => {
  it.each([
    ['2024-02-29', true],
    ['2026-02-29', false],
    ['2026-02-30', false],
    ['2026-04-31', false],
    ['2026-12-31', true],
    ['2000-02-29', true],
    ['1900-02-29', false],
    ['2100-02-29', false],
    ['2400-02-29', true],
    ['2026-02-28', true],
    ['2026-06-30', true],
    ['2026-11-31', false],
    ['2026-13-01', false],
    ['2026-00-10', false],
    ['2026-01-00', false],
    ['2026-01-32', false],
    ['26-01-01', false],
    ['2026-1-01', false],
    ['２０２６-01-01', false],
    ['2026-01-01 ', false],
  ] as const)('%s → %s, in de runtime en in Ajv', (datum, geldig) => {
    expect(isCalendarDate(datum)).toBe(geldig)
    const payload = structuredClone(parse(fixture('signaleringsplan/geldig/minimaal.binnenzak').text).payload) as Obj & { kop: Obj }
    payload.kop.opgesteldOp = datum
    expect(ajv(payload)).toBe(geldig)
    expect(isValidPayloadV1(payload)).toBe(geldig)
  })

  it('niet-strings zijn geen datum', () => {
    for (const v of [null, undefined, 20240229, {}, []]) expect(isCalendarDate(v)).toBe(false)
  })
})

describe('unieke id\'s (spec §4.1)', () => {
  const base = parse(fixture('signaleringsplan/geldig/volledig.binnenzak').text).payload as Obj & { kop: Obj; fasen: Obj[]; contacten: Obj[] }
  it('elke combinatie van onderdelen telt: kop, fase, item, contactpersoon', () => {
    expect(hasUniqueIds(base)).toBe(true)
    const fase0 = base.fasen[0] as Obj & { doen: Obj[] }
    const ids = [base.kop.id, base.fasen[1].id, fase0.doen[0].id, base.contacten[0].id, base.contacten[1].id] as string[]
    for (const bron of ids) {
      for (const doel of ids) {
        if (bron === doel) continue
        // Alleen het veld `id` van het doel krijgt de id van de bron; faseIds blijven ongemoeid.
        const tekst = JSON.stringify(base).replace(`"id":"${doel}"`, `"id":"${bron}"`)
        expect(hasUniqueIds(JSON.parse(tekst)), `${bron} en ${doel}`).toBe(false)
      }
    }
  })

  it('faseIds zijn verwijzingen en tellen niet mee', () => {
    const c = structuredClone(base) as typeof base & { contacten: (Obj & { faseIds: unknown[] })[] }
    expect(c.contacten[1].faseIds.length).toBe(2)
    expect(hasUniqueIds(c)).toBe(true)
  })

  it('een ongeldige payload heeft nooit unieke id\'s', () => {
    expect(hasUniqueIds(null)).toBe(false)
    expect(hasUniqueIds({})).toBe(false)
  })
})
