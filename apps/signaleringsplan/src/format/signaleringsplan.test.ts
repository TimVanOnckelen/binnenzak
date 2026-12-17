import { afterEach, describe, expect, it, vi } from 'vitest'
import { FormatError, READ_MAX_BYTES, decryptEnvelope, utf8Length } from '@binnenzak/core'
import { fixture, signaleringsplanFixturesIn } from '../../../../packages/core/src/testkit'
import {
  APP_ID,
  CURRENT_SCHEMA_VERSION,
  encryptPlanText,
  errorCode,
  migrate,
  needsPassphrase,
  normalizePayloadView,
  openBytes,
  openEncryptedText,
  openEnvelopeValue,
  openText,
  planFromTemplate,
  sanitizeItems,
  serializePlan,
  type OpenedPlan,
} from './signaleringsplan'
import { hasUniqueIds, isValidPayloadV1 } from './validate'
import { LIJSTEN, type SignaleringsplanPayload } from './types'

/*
 * Spec signaleringsplan.md §11.1 en §11.2, bouwplan #175 §3. Elke fixture is fictief; teksten met
 * MARKEER- dienen om te bewijzen dat ze nergens lekken (melding, log, versleuteld bestand).
 */

type Obj = Record<string, unknown>
/** Dezelfde zin als scripts/maak-versleutelde-fixture.mjs en fileCrypto.test.ts. */
const ZIN = 'binnenzak fixture zin één'
/** Sneller dan de 600 000 van de spec, binnen de leesgrenzen (alleen voor tests). */
const SNEL = { iterations: 100_000 }

const tekst = (naam: string) => fixture(`signaleringsplan/${naam}`).text
const parse = (t: string) => JSON.parse(t) as Obj
const MARKEER = /MARKEER[A-Z0-9-]*/g
const markeringen = (t: string) => [...new Set(t.match(MARKEER) ?? [])]

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn()
  } catch (e) {
    return e instanceof FormatError ? e.code : `geen FormatError: ${String(e)}`
  }
  return undefined
}
const asyncCodeOf = async (fn: () => Promise<unknown>): Promise<string | undefined> => {
  try {
    await fn()
  } catch (e) {
    return e instanceof FormatError ? e.code : `geen FormatError: ${String(e)}`
  }
  return undefined
}
const spyConsole = () => (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))

/** Teller als bron van nieuwe id's: voorspelbaar en zichtbaar verschillend van de fixtures. */
const counterIds = () => {
  let n = 0
  return () => `9e000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`
}

/** Alle id's van onderdelen, in volgorde. */
const payloadIds = (p: SignaleringsplanPayload) => [
  p.kop.id,
  ...p.fasen.flatMap((f) => [f.id, ...LIJSTEN.flatMap((l) => f[l].map((i) => i.id))]),
  ...p.contacten.map((c) => c.id),
]

/** Sleutels op elk niveau die niet in het model van §3.3 staan. */
const KOP = ['id', 'voornaam', 'achternaam', 'foto', 'opgesteldOp', 'evaluatieOp', 'opgesteldDoor']
const FASE = ['id', 'naam', 'toon', 'omschrijving', ...LIJSTEN]
const CONTACT = ['id', 'rol', 'naam', 'telefoon', 'wanneer', 'faseIds']
function onbekendeSleutels(p: SignaleringsplanPayload): string[] {
  const vreemd = (o: object, bekend: string[]) => Object.keys(o).filter((k) => !bekend.includes(k))
  return [
    ...vreemd(p, ['kop', 'view', 'fasen', 'contacten']),
    ...vreemd(p.kop, KOP),
    ...p.fasen.flatMap((f) => [...vreemd(f, FASE), ...LIJSTEN.flatMap((l) => f[l].flatMap((i) => vreemd(i, ['id', 'html'])))]),
    ...p.contacten.flatMap((c) => vreemd(c, CONTACT)),
  ]
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/* ---------- 2. round-trip (eerste acceptatiecriterium) ---------- */

/** Fixtures met een eigen verwachting, niet byte-gelijk (bouwplan §3 punt 2). */
const EIGEN_VERWACHTING = /\/(opmaak-buiten-subset|view-onbekend-[a-z]+|sjabloon[a-z-]*|versleuteld[a-z-]*)\.binnenzak$/

describe('round-trip: elke geldige fixture komt zonder verlies terug (§11.2 punt 2)', () => {
  const gewoon = signaleringsplanFixturesIn('geldig').filter((f) => !EIGEN_VERWACHTING.test(f.name))

  it('de lijst bevat de fixtures die het acceptatiecriterium noemt', () => {
    const namen = gewoon.map((f) => f.name.replace('signaleringsplan/geldig/', ''))
    for (const n of [
      'volledig', 'minimaal', 'lang', 'twaalf-fasen', 'dubbele-toon', 'lege-naam-en-items', 'verweesde-faseids', 'met-foto',
      'onbekende-velden', 'view-bord', 'view-leesversie', 'item-lang-zichtbaar', 'markeerteksten',
    ]) expect(namen).toContain(`${n}.binnenzak`)
  })

  it.each(gewoon.map((f) => [f.name, f.text] as const))('%s is byte-gelijk na openen en bewaren', (_, t) => {
    const opened = openText(t)
    expect(opened.readOnly).toBe(false)
    expect(opened.fromTemplate).toBe(false)
    expect(serializePlan(opened.plan, opened.meta)).toBe(t)
  })

  it('verweesde faseIds blijven staan: de schrijver ruimt niet op (§4.2 C3)', () => {
    const t = tekst('geldig/verweesde-faseids.binnenzak')
    const opened = openText(t)
    expect(opened.plan.contacten[0].faseIds).toHaveLength(2)
    expect(parse(serializePlan(opened.plan, opened.meta))).toEqual(parse(t))
  })

  it('een ontbrekende view blijft ontbreken, ook na een wijziging', () => {
    const opened = openText(tekst('geldig/minimaal.binnenzak'))
    expect(opened.plan).not.toHaveProperty('view')
    opened.plan.kop.voornaam = 'Ander'
    expect((parse(serializePlan(opened.plan, opened.meta)).payload as Obj)).not.toHaveProperty('view')
  })

  it('onbekende velden op elk niveau blijven, ook in de envelop (ADR-0003 punt 5)', () => {
    const opened = openText(tekst('geldig/onbekende-velden.binnenzak'))
    expect(opened.meta.envelope.toekomstEnvelop).toBe('ongewijzigd terug')
    expect(onbekendeSleutels(opened.plan).sort()).toEqual(['toekomstContact', 'toekomstFase', 'toekomstItem', 'toekomstKop', 'toekomstPayload'])
  })

  it('history en comments komen ongewijzigd terug', () => {
    const t = tekst('geldig/volledig.binnenzak')
    const opened = openText(t)
    const bron = parse(t)
    expect(opened.meta.envelope.history).toEqual(bron.history)
    expect(opened.meta.envelope.comments).toEqual(bron.comments)
  })
})

/* ---------- 3. ongeldig weigeren zonder inhoud (tweede acceptatiecriterium) ---------- */

describe('ongeldig: weigeren met een melding zonder inhoud (§9, §11.2 punt 6)', () => {
  const ongeldig = signaleringsplanFixturesIn('ongeldig')

  it('de lijst bevat de gevallen van het acceptatiecriterium', () => {
    const namen = ongeldig.map((f) => f.name.replace('signaleringsplan/ongeldig/', '').replace('.binnenzak', ''))
    for (const n of [
      'verkeerde-types', 'html-601', 'eenenveertig-items', 'dertien-fasen', 'nul-fasen', 'toon-onbekend', 'toon-hoofdletter',
      'item-tekst-in-plaats-van-html', 'dubbele-id', 'faseids-geen-uuid', 'datum-30-februari', 'telefoon-javascript',
      'foto-https', 'foto-svg', 'besturingsteken-in-naam', 'html-regelbreuk', 'html-besturingsteken', 'omschrijving-201',
      'html-getal', 'html-object', 'proto-sleutels',
    ]) expect(namen).toContain(n)
  })

  it.each(ongeldig.map((f) => [f.name, f.text] as const))('%s: ongeldig, en geen markeertekst in melding of log', (_, t) => {
    const merk = markeringen(t)
    expect(merk.length).toBeGreaterThan(0)
    const consoleSpies = spyConsole()
    let fout: unknown
    try {
      openText(t)
    } catch (e) {
      fout = e
    }
    expect(fout).toBeInstanceOf(FormatError)
    const f = fout as FormatError
    expect(f.code).toBe('ongeldig')
    expect(errorCode(f)).toBe('ongeldig')
    // Zolang er geen i18n is (#177), is de code de melding.
    for (const zichtbaar of [f.message, String(f), f.stack ?? '', JSON.stringify(f), errorCode(f)]) {
      expect(zichtbaar).not.toMatch(/MARKEER/)
      for (const m of merk) expect(zichtbaar).not.toContain(m)
    }
    expect(f.message).toBe('binnenzak-formaat: ongeldig')
    for (const s of consoleSpies) expect(s).not.toHaveBeenCalled()
  })

  it('ook via openBytes en openEnvelopeValue', () => {
    const t = tekst('ongeldig/dubbele-id.binnenzak')
    expect(codeOf(() => openBytes(new TextEncoder().encode(t)))).toBe('ongeldig')
    expect(codeOf(() => openEnvelopeValue(parse(t)))).toBe('ongeldig')
  })

  it('__proto__ op elk niveau: geen prototype-vervuiling', () => {
    expect(codeOf(() => openText(tekst('ongeldig/proto-sleutels.binnenzak')))).toBe('ongeldig')
    expect(({} as Obj).polluted).toBeUndefined()
    expect(Object.prototype).not.toHaveProperty('polluted')
    expect(Object.prototype).not.toHaveProperty('kop')
  })

  it('__proto__ als onbekend veld naast geldige velden: openen, bewaren, geen vervuiling', () => {
    const bron = tekst('geldig/minimaal.binnenzak').replace('"kop": {', '"__proto__": { "polluted": "ja" },\n    "kop": {')
    const opened = openText(bron)
    expect(({} as Obj).polluted).toBeUndefined()
    expect(Object.getPrototypeOf(opened.plan)).toBe(Object.prototype)
    expect(Object.prototype.hasOwnProperty.call(opened.plan, '__proto__')).toBe(true)
    const uit = serializePlan(opened.plan, opened.meta)
    expect(uit).toContain('"__proto__"')
    expect(({} as Obj).polluted).toBeUndefined()
  })

  it('een item dat na de sanitizer het schema schendt, wordt geweigerd (een plan dat opent, kan ook bewaard worden)', () => {
    const env = parse(tekst('geldig/minimaal.binnenzak')) as Obj & { payload: SignaleringsplanPayload }
    // `&#10;` is geen besturingsteken in het bestand, maar wordt er een in de tekst van de DOM.
    env.payload.fasen[0].signalen = [{ id: '9f000000-0000-4000-8000-000000000001', html: '<p>a&#10;b</p>' }]
    expect(isValidPayloadV1(env.payload)).toBe(true)
    expect(codeOf(() => openEnvelopeValue(env))).toBe('ongeldig')
    // Losse tekst krijgt een <p>: 600 tekens worden er 607.
    env.payload.fasen[0].signalen = [{ id: '9f000000-0000-4000-8000-000000000001', html: 'a'.repeat(600) }]
    expect(isValidPayloadV1(env.payload)).toBe(true)
    expect(codeOf(() => openEnvelopeValue(env))).toBe('ongeldig')
  })
})

/* ---------- 4. andere app en nieuwere versie (derde acceptatiecriterium) ---------- */

describe('andere app en nieuwere schemaVersion (ADR-0003 punt 4, §3.7, §9)', () => {
  it('een Gezinsplan-bestand geeft andere-app', () => {
    for (const f of signaleringsplanFixturesIn('andere-app')) expect(codeOf(() => openText(f.text)), f.name).toBe('andere-app')
  })

  it('schemaVersion 2 opent alleen-lezen, met de payload onaangeroerd', () => {
    const t = tekst('toekomst/schema-2.binnenzak')
    const bron = parse(t)
    const waarde = parse(t)
    const opened = openEnvelopeValue(waarde)
    expect(opened.readOnly).toBe(true)
    expect(opened.meta.readOnly).toBe(true)
    expect(opened.plan).toEqual(bron.payload)
    expect(waarde).toEqual(bron)
    // Het onbekende veld van versie 2 blijft in het plan, maar wordt nergens getoond of gelezen.
    expect(opened.plan.nieuwInVersie2).toEqual({ soort: 'fictief' })
  })

  it('een alleen-lezen plan wordt nooit teruggeschreven', () => {
    const opened = openText(tekst('toekomst/schema-2.binnenzak'))
    expect(codeOf(() => serializePlan(opened.plan, opened.meta))).toBe('nieuwere-payload')
    // Ook niet als de oproeper de vlag in het resultaat negeert of het plan wijzigt.
    opened.plan.kop.voornaam = 'Ander'
    expect(codeOf(() => serializePlan(opened.plan, opened.meta))).toBe('nieuwere-payload')
  })

  it('schemaVersion 2 die niet als v1 te tonen is: nieuwere-payload, geen plan, geen inhoud in de melding', () => {
    const t = tekst('toekomst/schema-2-andere-vorm.binnenzak')
    const consoleSpies = spyConsole()
    let fout: unknown
    try {
      openText(t)
    } catch (e) {
      fout = e
    }
    expect((fout as FormatError).code).toBe('nieuwere-payload')
    expect((fout as FormatError).message).not.toMatch(/MARKEER/)
    for (const s of consoleSpies) expect(s).not.toHaveBeenCalled()
  })

  it('migrate(1, p) is de identiteit; migrate(2, p) geeft nieuwere-payload', () => {
    const p = parse(tekst('geldig/volledig.binnenzak')).payload
    const kopie = structuredClone(p)
    const newId = vi.fn(counterIds())
    expect(migrate(1, p, newId)).toBe(p)
    expect(p).toEqual(kopie)
    expect(newId).not.toHaveBeenCalled()
    expect(codeOf(() => migrate(2, p))).toBe('nieuwere-payload')
    expect(codeOf(() => migrate(0, p))).toBe('ongeldig')
    expect(CURRENT_SCHEMA_VERSION).toBe(1)
    expect(APP_ID).toBe('signaleringsplan')
  })

  it('een sjabloon met schemaVersion 2 geeft nieuwere-payload en geen plan (§3.8 S2)', () => {
    expect(codeOf(() => openText(tekst('toekomst/sjabloon-schema-2.binnenzak')))).toBe('nieuwere-payload')
  })

  it('de andere codes van core komen ongewijzigd door', () => {
    expect(codeOf(() => openText('geen json'))).toBe('geen-json')
    expect(codeOf(() => openText('{"a":1}'))).toBe('geen-envelop')
    expect(codeOf(() => openText(tekst('geldig/minimaal.binnenzak').replace('"formatVersion": 1', '"formatVersion": 2')))).toBe('nieuwere-envelop')
    const versleuteld = tekst('geldig/versleuteld.binnenzak')
    expect(codeOf(() => openText(versleuteld))).toBe('versleuteld')
    let fout: unknown
    try {
      openText(versleuteld)
    } catch (e) {
      fout = e
    }
    expect(needsPassphrase(fout)).toBe(true)
    expect(errorCode(new Error('MARKEER-X'))).toBe('ongeldig')
  })
})

/* ---------- 5. ADR-0016 en versleuteling (vierde acceptatiecriterium) ---------- */

describe('versleuteld bestand en onbekende velden (ADR-0012, ADR-0016, §3.5, §11.2 punt 3)', () => {
  it('ontsleuteld is het plan gelijk aan de onversleutelde bron; het onbekende envelopveld komt terug uit extra', async () => {
    const opened = await openEncryptedText(tekst('geldig/versleuteld.binnenzak'), ZIN)
    const bron = openText(tekst('geldig/markeerteksten.binnenzak'))
    expect(opened.encrypted).toBe(true)
    expect(opened.plan).toEqual(bron.plan)
    expect(opened.meta.envelope.reviewer).toBe('MARKEER-ENVELOP')
    // Het item met strong en li overleeft de sanitizer ongewijzigd.
    expect(opened.plan.fasen[0].doen[0].html).toBe('<p>Zeg <strong>MARKEER-ITEM-STRONG</strong></p><ul><li><p>MARKEER-ITEM-LI</p></li></ul>')
  })

  it('in het versleutelde bestand staat geen markeertekst en geen veldnaam van de payload leesbaar', () => {
    const t = tekst('geldig/versleuteld.binnenzak')
    const bron = tekst('geldig/markeerteksten.binnenzak')
    const merk = markeringen(bron)
    expect(merk).toEqual(expect.arrayContaining([
      'MARKEERVOORNAAM', 'MARKEERACHTERNAAM', 'MARKEER-FASENAAM', 'MARKEER-ITEM-P', 'MARKEER-ITEM-STRONG', 'MARKEER-ITEM-LI',
      'MARKEER-ROL', 'MARKEER-CONTACTNAAM', 'MARKEER-WANNEER', 'MARKEER-ENVELOP',
    ]))
    for (const m of merk) expect(t).not.toContain(m)
    for (const veld of ['"voornaam"', '"achternaam"', '"telefoon"', '"rol"', '"naam"', '"reviewer"', '+32 000']) expect(t).not.toContain(veld)
  })

  it('een onbekend veld naast de ciphertext valt weg bij het openen', async () => {
    const t = tekst('geldig/versleuteld-onbekend-naast-ciphertext.binnenzak')
    expect(parse(t).naastCiphertext).toBe('MARKEER-NAAST-CIPHERTEXT')
    const opened = await openEncryptedText(t, ZIN)
    expect(opened.meta.envelope).not.toHaveProperty('naastCiphertext')
    expect(JSON.stringify(opened)).not.toContain('MARKEER-NAAST-CIPHERTEXT')
    // Het veld in extra (onder de AAD) blijft wel.
    expect(opened.meta.envelope.reviewer).toBe('MARKEER-ENVELOP')
  })

  it('openen, bewaren, versleutelen en heropenen: inhoud diep gelijk, buiten de ciphertext geen onbekend veld en geen markeertekst', async () => {
    const opened = await openEncryptedText(tekst('geldig/versleuteld-onbekend-naast-ciphertext.binnenzak'), ZIN)
    const klaar = serializePlan(opened.plan, opened.meta)
    const versleuteld = await encryptPlanText(klaar, ZIN, SNEL)
    const buiten = parse(versleuteld)
    expect(Object.keys(buiten)).toEqual(['formatVersion', 'app', 'schemaVersion', 'kind', 'id', 'createdAt', 'updatedAt', 'lock', 'history', 'comments', 'encryption', 'payload'])
    expect(versleuteld).not.toMatch(/MARKEER/)
    expect(versleuteld).not.toContain('"voornaam"')
    const terug = await openEncryptedText(versleuteld, ZIN)
    expect(terug.plan).toEqual(opened.plan)
    expect(terug.meta.envelope).toEqual(opened.meta.envelope)
    expect(terug.meta.envelope.reviewer).toBe('MARKEER-ENVELOP')
    expect(terug.meta.envelope).not.toHaveProperty('naastCiphertext')
  })

  it('history en comments van het versleutelde bestand komen uit de ciphertext', async () => {
    const opened = await openEncryptedText(tekst('geldig/versleuteld.binnenzak'), ZIN)
    expect((opened.meta.envelope.comments as Obj[])[0].nodeId).toBe(opened.plan.kop.id)
    expect(opened.meta.envelope.history).toHaveLength(1)
  })

  it('een verkeerde zin geeft een fout zonder inhoud', async () => {
    const consoleSpies = spyConsole()
    await expect(openEncryptedText(tekst('geldig/versleuteld.binnenzak'), 'verkeerde zin van twaalf')).rejects.toMatchObject({ code: 'verkeerde-zin' })
    for (const s of consoleSpies) expect(s).not.toHaveBeenCalled()
  })

  it('een versleuteld bestand van een andere app geeft andere-app', async () => {
    expect(await asyncCodeOf(() => openEncryptedText(fixture('geldig/versleuteld-v4.binnenzak').text, ZIN))).toBe('andere-app')
  })
})

/* ---------- 6. sanitizer in het leespad ---------- */

describe('sanitizer in het leespad (§3.3.1, §10 punt 2)', () => {
  const MXSS_IN_STYLE = new Set([14, 15])
  const verwacht = JSON.parse(tekst('geldig/opmaak-buiten-subset.verwacht.json')) as { items: { id: string; html: string }[] }

  it('elk item geeft de vastgelegde uitvoer: geen attribuut, geen URL, geen script, de tekst blijft', () => {
    const bron = parse(tekst('geldig/opmaak-buiten-subset.binnenzak')).payload as SignaleringsplanPayload
    const opened = openText(tekst('geldig/opmaak-buiten-subset.binnenzak'))
    const items = opened.plan.fasen[0].signalen
    expect(items.map(({ id, html }) => ({ id, html }))).toEqual(verwacht.items)
    items.forEach((item, i) => {
      expect(item.html).not.toMatch(/<[a-z]+\s/i) // geen enkel attribuut
      expect(item.html).not.toMatch(/https?:|javascript:|script|onerror|onclick|style|class|href|src/i)
      expect(item.html).toMatch(/^(<(p|ul)>.*)?$/)
      // De tekst `tekstN` van elk item blijft, behalve bij de mXSS-patronen (14 en 15): daar staat
      // ze in een <style>, en de inhoud van style valt helemaal weg (§3.3.1).
      expect(bron.fasen[0].signalen[i].html).toContain(`tekst${i + 1}`)
      if (MXSS_IN_STYLE.has(i + 1)) expect(item.html).toBe('')
      else expect(item.html).toContain(`tekst${i + 1}`)
    })
  })

  it('stabiel: de gesaneerde vorm bewaren en opnieuw openen geeft byte-gelijk dezelfde tekst', () => {
    const opened = openText(tekst('geldig/opmaak-buiten-subset.binnenzak'))
    const eens = serializePlan(opened.plan, opened.meta)
    const weer = openText(eens)
    expect(serializePlan(weer.plan, weer.meta)).toBe(eens)
  })

  it('een item in de subset blijft dezelfde string', () => {
    const opened = openText(tekst('geldig/volledig.binnenzak'))
    const bron = parse(tekst('geldig/volledig.binnenzak')).payload as SignaleringsplanPayload
    expect(opened.plan.fasen.map((f) => LIJSTEN.map((l) => f[l].map((i) => i.html)))).toEqual(bron.fasen.map((f) => LIJSTEN.map((l) => f[l].map((i) => i.html))))
  })

  it('bij het openen geen fetch en geen Image (geen netwerkverzoek, ADR-0001)', async () => {
    const fetch = vi.fn()
    const image = vi.fn()
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('Image', image)
    openText(tekst('geldig/opmaak-buiten-subset.binnenzak'))
    openText(tekst('geldig/twaalf-fasen.binnenzak'))
    await openEncryptedText(tekst('geldig/versleuteld.binnenzak'), ZIN)
    expect(fetch).not.toHaveBeenCalled()
    expect(image).not.toHaveBeenCalled()
  })

  it('sanitizeItems bouwt nieuwe objecten en laat onbekende velden staan', () => {
    const opened = openText(tekst('geldig/onbekende-velden.binnenzak'))
    const schoon = sanitizeItems(opened.plan)
    expect(schoon).not.toBe(opened.plan)
    expect(schoon).toEqual(opened.plan)
  })
})

/* ---------- view ---------- */

describe('een onbekende view valt weg zonder melding (§3.3, §9)', () => {
  it.each(['hoofdletter', 'kaart', 'null', 'getal'])('view-onbekend-%s', (naam) => {
    const consoleSpies = spyConsole()
    const opened = openText(tekst(`geldig/view-onbekend-${naam}.binnenzak`))
    expect(opened.plan).not.toHaveProperty('view')
    expect(opened.readOnly).toBe(false)
    expect((parse(serializePlan(opened.plan, opened.meta)).payload as Obj)).not.toHaveProperty('view')
    for (const s of consoleSpies) expect(s).not.toHaveBeenCalled()
  })

  it('een geldige view blijft dezelfde referentie', () => {
    const p = { kop: {}, view: 'leesversie' }
    expect(normalizePayloadView(p)).toBe(p)
    expect(normalizePayloadView({ view: 'Bord', a: 1 })).toEqual({ a: 1 })
  })
})

/* ---------- 7. grootte ---------- */

describe('grootte (B-19, B-35, §3.4)', () => {
  it('meer dan 30 MB geeft te-groot (uit core)', () => {
    expect(codeOf(() => openBytes(new Uint8Array(READ_MAX_BYTES + 1)))).toBe('te-groot')
  })

  it('het plan met 12 fasen en 40 items (ASCII) blijft onder 5 MB en opent', () => {
    const t = tekst('geldig/twaalf-fasen.binnenzak')
    expect(utf8Length(t)).toBeLessThan(5_000_000)
    const opened = openBytes(new TextEncoder().encode(t))
    expect(opened.plan.fasen).toHaveLength(12)
    expect(opened.plan.fasen.every((f) => LIJSTEN.every((l) => f[l].length === 40 && f[l].every((i) => i.html.length === 600)))).toBe(true)
    expect(opened.plan.contacten).toHaveLength(40)
  })

  it('het lange plan zit op de editorlimiet (6 fasen, 20 items van 300 zichtbare tekens)', () => {
    const opened = openText(tekst('geldig/lang.binnenzak'))
    expect(opened.plan.fasen).toHaveLength(6)
    expect(opened.plan.contacten).toHaveLength(20)
    const zichtbaar = (html: string) => html.replace(/<[^>]*>/g, '').length
    expect(opened.plan.fasen.every((f) => LIJSTEN.every((l) => f[l].length === 20 && f[l].every((i) => zichtbaar(i.html) === 300)))).toBe(true)
    expect(opened.plan.fasen[0].signalen.some((i) => i.html.includes('<ul>') && i.html.includes('<strong>'))).toBe(true)
  })
})

/* ---------- 8. sjabloon (S2) ---------- */

describe('plan uit een sjabloon (§3.8 S2)', () => {
  const NU = new Date('2026-12-18T08:00:00.000Z')
  const open = (naam: string) => openText(tekst(naam), { newId: counterIds(), now: () => NU })

  /** Alle id's nieuw, faseIds mee omgezet, de envelop nieuw en leeg. */
  function controleerNieuw(opened: OpenedPlan, bron: SignaleringsplanPayload) {
    const oud = new Set(payloadIds(bron))
    const nieuw = payloadIds(opened.plan)
    expect(nieuw).toHaveLength(oud.size)
    for (const id of nieuw) expect(oud.has(id)).toBe(false)
    expect(hasUniqueIds(opened.plan)).toBe(true)
    // faseIds verwijzen naar de nieuwe id's, op dezelfde plaats.
    bron.contacten.forEach((c, i) => {
      const verwacht = c.faseIds.filter((f) => bron.fasen.some((x) => x.id === f)).map((f) => opened.plan.fasen[bron.fasen.findIndex((x) => x.id === f)].id)
      expect(opened.plan.contacten[i].faseIds).toEqual(verwacht)
    })
    const env = opened.meta.envelope
    expect(env.kind).toBe('document')
    expect(env.createdAt).toBe(NU.toISOString())
    expect(env.updatedAt).toBe(NU.toISOString())
    expect(env.history).toEqual([])
    expect(env.comments).toEqual([])
    expect(env.lock).toBeNull()
    expect(Object.keys(env).sort()).toEqual(['comments', 'createdAt', 'encryption', 'history', 'id', 'kind', 'lock', 'updatedAt'])
    expect(opened.fromTemplate).toBe(true)
    expect(opened.readOnly).toBe(false)
  }

  it('een sjabloon zonder persoonsgegevens: nieuwe id\'s, geen meldingen, rol, wanneer, fasen en items blijven', () => {
    const t = tekst('geldig/sjabloon.binnenzak')
    const bron = parse(t).payload as SignaleringsplanPayload
    const opened = open('geldig/sjabloon.binnenzak')
    controleerNieuw(opened, bron)
    expect(opened.templateHadPersonalData).toBe(false)
    expect(opened.templateHadUnknownFields).toBe(false)
    expect(opened.plan.contacten[0]).toMatchObject({ rol: 'Coördinator van wacht', wanneer: 'Bij rood' })
    expect(opened.plan.fasen[1].doen[0].html).toBe('<p>Bel de <strong>coördinator</strong></p>')
    expect(opened.plan.fasen.map((f) => [f.naam, f.toon, f.omschrijving])).toEqual(bron.fasen.map((f) => [f.naam, f.toon, f.omschrijving]))
  })

  it('sjabloon-met-persoonsgegevens: lege persoonsvelden en de vlag, zonder waarden', () => {
    const t = tekst('geldig/sjabloon-met-persoonsgegevens.binnenzak')
    const consoleSpies = spyConsole()
    const opened = open('geldig/sjabloon-met-persoonsgegevens.binnenzak')
    controleerNieuw(opened, parse(t).payload as SignaleringsplanPayload)
    expect(opened.templateHadPersonalData).toBe(true)
    expect(opened.templateHadUnknownFields).toBe(false)
    expect(opened.plan.kop).toEqual({ id: opened.plan.kop.id, voornaam: '', achternaam: '', foto: null, opgesteldOp: null, evaluatieOp: null, opgesteldDoor: '' })
    expect(opened.plan.contacten[0]).toMatchObject({ naam: '', telefoon: '', rol: 'Coördinator van wacht', wanneer: 'Bij rood' })
    const uit = serializePlan(opened.plan, opened.meta)
    expect(uit).not.toMatch(/MARKEER/)
    expect(uit).not.toContain('+32 000')
    expect(JSON.stringify(opened)).not.toMatch(/MARKEER/)
    for (const s of consoleSpies) expect(s).not.toHaveBeenCalled()
  })

  it('sjabloon-met-onbekende-velden: geen onbekend veld en geen markeertekst in het plan of het bestand; de bron blijft byte-gelijk', () => {
    const t = tekst('geldig/sjabloon-met-onbekende-velden.binnenzak')
    const voor = t.slice()
    const waarde = parse(t)
    const opened = openEnvelopeValue(waarde, { newId: counterIds(), now: () => NU })
    controleerNieuw(opened, parse(t).payload as SignaleringsplanPayload)
    expect(opened.templateHadUnknownFields).toBe(true)
    expect(opened.templateHadPersonalData).toBe(false)
    expect(onbekendeSleutels(opened.plan)).toEqual([])
    expect(JSON.stringify(opened)).not.toMatch(/MARKEER/)
    const uit = serializePlan(opened.plan, opened.meta)
    expect(uit).not.toMatch(/MARKEER|notitie/)
    expect(t).toBe(voor)
    expect(waarde).toEqual(parse(t))
  })

  it('sjabloon-versleuteld-met-onbekende-velden: geen extra, geen onbekend veld, geen markeertekst, ook niet na bewaren en versleutelen', async () => {
    const t = tekst('geldig/sjabloon-versleuteld-met-onbekende-velden.binnenzak')
    // Het onbekende envelopveld zit echt in extra in de ciphertext (ADR-0016).
    const binnen = await decryptEnvelope(parse(t), ZIN, APP_ID)
    expect(binnen.notitie).toBe('MARKEER-ONBEKEND-ENVELOP')
    const opened = await openEncryptedText(t, ZIN, { newId: counterIds(), now: () => NU })
    controleerNieuw(opened, binnen.payload as SignaleringsplanPayload)
    expect(opened.templateHadUnknownFields).toBe(true)
    expect(opened.meta.envelope).not.toHaveProperty('extra')
    expect(opened.meta.envelope).not.toHaveProperty('notitie')
    expect(onbekendeSleutels(opened.plan)).toEqual([])
    expect(JSON.stringify(opened)).not.toMatch(/MARKEER/)
    // Een plan uit een sjabloon zet encryptedOrigin uit (§5.4): geen vlag `encrypted`.
    expect(opened.encrypted).toBeUndefined()
    const klaar = serializePlan(opened.plan, opened.meta)
    expect(klaar).not.toMatch(/MARKEER|notitie/)
    const terug = await openEncryptedText(await encryptPlanText(klaar, ZIN, SNEL), ZIN)
    expect(JSON.stringify(terug)).not.toMatch(/MARKEER|notitie/)
    expect(terug.meta.envelope).not.toHaveProperty('extra')
  })

  it('een verweesde faseId in een sjabloon gaat niet mee: hij wijst naar niets in het nieuwe plan', () => {
    const env = parse(tekst('geldig/verweesde-faseids.binnenzak'))
    env.kind = 'template'
    const opened = openEnvelopeValue(env, { newId: counterIds(), now: () => NU })
    expect(opened.plan.contacten[0].faseIds).toEqual([opened.plan.fasen[0].id])
  })

  it('planFromTemplate weigert een ongeldige payload en een andere versie', () => {
    const env = parse(tekst('geldig/sjabloon.binnenzak'))
    const ongeldig = { ...env, payload: { ...(env.payload as Obj), fasen: [] } }
    expect(codeOf(() => planFromTemplate(ongeldig as never, NU.toISOString(), counterIds()))).toBe('ongeldig')
    expect(codeOf(() => planFromTemplate({ ...env, schemaVersion: 2 } as never, NU.toISOString(), counterIds()))).toBe('nieuwere-payload')
  })

  it('een gewoon document is geen sjabloon', () => {
    const opened = openText(tekst('geldig/volledig.binnenzak'))
    expect(opened.fromTemplate).toBe(false)
    expect(opened.templateHadPersonalData).toBe(false)
    expect(opened.templateHadUnknownFields).toBe(false)
  })
})

/* ---------- schrijver ---------- */

describe('schrijver', () => {
  it('weigert een plan dat het schema schendt, zonder inhoud in de fout', () => {
    const opened = openText(tekst('geldig/volledig.binnenzak'))
    const consoleSpies = spyConsole()
    const fout = { ...opened.plan, fasen: [] }
    expect(codeOf(() => serializePlan(fout, opened.meta))).toBe('ongeldig')
    const dubbel = structuredClone(opened.plan)
    dubbel.contacten[0].id = dubbel.kop.id
    expect(codeOf(() => serializePlan(dubbel, opened.meta))).toBe('ongeldig')
    for (const s of consoleSpies) expect(s).not.toHaveBeenCalled()
  })

  it('schrijft bekende velden in vaste volgorde, onbekende erachter', () => {
    const opened = openText(tekst('geldig/onbekende-velden.binnenzak'))
    const geschud = {
      toekomstPayload: opened.plan.toekomstPayload,
      contacten: opened.plan.contacten.map((c) => ({ faseIds: c.faseIds, toekomstContact: c.toekomstContact, rol: c.rol, id: c.id })),
      fasen: opened.plan.fasen,
      view: opened.plan.view,
      kop: { toekomstKop: opened.plan.kop.toekomstKop, voornaam: opened.plan.kop.voornaam, id: opened.plan.kop.id },
    } as unknown as SignaleringsplanPayload
    expect(serializePlan(geschud, opened.meta)).toBe(tekst('geldig/onbekende-velden.binnenzak'))
  })

  it('saneert opnieuw bij het schrijven (verdediging in de diepte)', () => {
    const opened = openText(tekst('geldig/minimaal.binnenzak'))
    opened.plan.fasen[0].signalen.push({ id: '9f000000-0000-4000-8000-000000000002', html: '<p onclick="x">a<img src="https://tracker.example/p.png"></p>' })
    const uit = parse(serializePlan(opened.plan, opened.meta)) as { payload: SignaleringsplanPayload }
    expect(uit.payload.fasen[0].signalen[0].html).toBe('<p>a</p>')
  })

  it('withoutCollaboration laat history en comments weg, het plan blijft', () => {
    const opened = openText(tekst('geldig/volledig.binnenzak'))
    const uit = parse(serializePlan(opened.plan, opened.meta, { withoutCollaboration: true }))
    expect(uit.history).toEqual([])
    expect(uit.comments).toEqual([])
    expect(uit.payload).toEqual(parse(tekst('geldig/volledig.binnenzak')).payload)
  })
})
