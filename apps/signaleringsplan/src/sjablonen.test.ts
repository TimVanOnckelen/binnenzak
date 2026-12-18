import { describe, expect, it } from 'vitest'
import { createMemoryConnector, createFileConnector } from '@binnenzak/connectors'
import { readEnvelope } from '@binnenzak/core'
import { ajvValidate } from '../../../packages/core/src/testkit'
import { planFromTemplate, serializePlan, openText } from './format/signaleringsplan'
import { hasUniqueIds, isValidPayloadV1 } from './format/validate'
import { LIJSTEN, type SignaleringsplanPayload } from './format/types'
import nlBE from './i18n/nl-BE.json'
import { STARTKEUZES, STARTSJABLONEN, keuzeTeksten, startsjabloon } from './sjablonen'
import { createPlanSession } from './usePlan'
import { TEXTS } from './test/markeerplan'

/*
 * #185: de meegeleverde startsjablonen. Elk sjabloon is een geldige envelop met `kind: "template"`,
 * een payload die het schema van #175 haalt, zonder persoonsgegevens en zonder merknaam.
 */

/**
 * Merknamen en beschermde namen van methodieken die in een sjabloon pas mogen na vastgelegde
 * juridische goedkeuring (B-18, B-59, Q-04; #170). Kleine letters. Aanvullen kan altijd.
 */
const VERBODEN_TERMEN = ['signs of safety', 'safety planning', 'safety circle', 'geef me de vijf', 'eigen kracht', 'sociale netwerkanalyse', 'tom-model', 'ethos', 'mentaliseren', 'collaborative problem solving']

const EMAIL = /[^\s@]+@[^\s@]+/
// Een reeks van minstens 7 cijfers, ook met spaties, punten, haakjes of streepjes ertussen.
const TELEFOON = /(?:\+|00)?\d(?:[\s().\-/]*\d){6,}/

const tekstenVan = (p: SignaleringsplanPayload): string[] => [
  p.kop.voornaam,
  ...p.fasen.flatMap((f) => [f.naam, f.omschrijving ?? '', ...LIJSTEN.flatMap((l) => f[l].map((i) => i.html))]),
  ...p.contacten.flatMap((c) => [c.rol, c.wanneer ?? '', c.naam ?? '', c.telefoon ?? '']),
]

describe.each(STARTSJABLONEN)('startsjabloon %s', (naam) => {
  const env = startsjabloon(naam)
  const payload = env.payload as SignaleringsplanPayload

  it('is een sjabloon van Signaleringsplan en haalt het schema van de envelop', () => {
    expect(env.kind).toBe('template')
    expect(env.app).toBe('signaleringsplan')
    expect(ajvValidate.envelope(JSON.parse(JSON.stringify(env)))).toBe(true)
    expect(readEnvelope(JSON.parse(JSON.stringify(env)), 'signaleringsplan').kind).toBe('template')
  })

  it('haalt het schema van de payload (Ajv en de lezer) en heeft unieke id`s', () => {
    expect(ajvValidate.signaleringsplanV1(payload)).toBe(true)
    expect(isValidPayloadV1(payload)).toBe(true)
    expect(hasUniqueIds(payload)).toBe(true)
  })

  it('heeft groen, oranje en rood, voorbeeldzinnen en contactpersonen met alleen een rol', () => {
    expect(payload.fasen.map((f) => f.toon)).toEqual(['groen', 'oranje', 'rood'])
    for (const f of payload.fasen) for (const l of LIJSTEN) expect(f[l].length, `${f.naam} ${l}`).toBeGreaterThan(0)
    expect(payload.contacten.length).toBeGreaterThan(0)
    for (const c of payload.contacten) {
      expect(c.rol).not.toBe('')
      expect(c.naam ?? '').toBe('')
      expect(c.telefoon ?? '').toBe('')
      expect(c.faseIds).toHaveLength(1)
    }
    expect(payload.kop.voornaam).toBe('')
  })

  it('bevat geen e-mailadres of telefoonnummer', () => {
    // Het telefoonpatroon alleen op de teksten: id's en tijdstempels in de envelop bevatten ook cijferreeksen.
    expect(JSON.stringify(env)).not.toMatch(EMAIL)
    for (const s of tekstenVan(payload)) {
      expect(s).not.toMatch(EMAIL)
      expect(s).not.toMatch(TELEFOON)
    }
  })

  it('bevat geen merknaam van een methodiek (B-18, B-59, Q-04)', () => {
    const alles = JSON.stringify(env).toLowerCase()
    for (const term of VERBODEN_TERMEN) expect(alles, term).not.toContain(term)
  })

  it('is te bewaren en weer te openen als plan uit een sjabloon', () => {
    const maker = planFromTemplate(env, '2026-01-01T00:00:00.000Z', (() => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` })())
    const text = serializePlan(maker.plan, { envelope: maker.envelope, readOnly: false })
    expect(openText(text).plan.fasen).toHaveLength(3)
    expect(maker.templateHadPersonalData).toBe(false)
    expect(maker.templateHadUnknownFields).toBe(false)
  })
})

describe('sjablonen in de vertaalbestanden (B-07)', () => {
  it('elke zichtbare tekst van een sjabloon komt uit nl-BE.json', () => {
    for (const naam of STARTSJABLONEN) {
      const env = startsjabloon(naam)
      const waarden = new Set(Object.values(nlBE).map((v) => `<p>${v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`))
      const p = env.payload as SignaleringsplanPayload
      for (const f of p.fasen) for (const l of LIJSTEN) for (const i of f[l]) expect(waarden.has(i.html), i.html).toBe(true)
      for (const c of p.contacten) expect(Object.values(nlBE)).toContain(c.rol)
    }
  })

  it('geen enkele sjabloontekst in de catalogus bevat een merknaam, e-mailadres of telefoonnummer', () => {
    for (const [k, v] of Object.entries(nlBE).filter(([k]) => k.startsWith('sjabloon.'))) {
      expect(v.toLowerCase(), k).not.toMatch(new RegExp(VERBODEN_TERMEN.join('|')))
      expect(v, k).not.toMatch(EMAIL)
      expect(v, k).not.toMatch(TELEFOON)
    }
  })

  it('biedt minstens twee startsjablonen en een leeg plan aan, elk met titel en uitleg', () => {
    expect(STARTSJABLONEN.length).toBeGreaterThanOrEqual(2)
    expect(STARTKEUZES).toContain('leeg')
    for (const k of STARTKEUZES) {
      const t = keuzeTeksten(k)
      expect(t.titel).not.toBe('')
      expect(t.uitleg).not.toBe('')
    }
  })
})

describe('een nieuw plan uit een sjabloon', () => {
  const sessie = () => createPlanSession({ store: createMemoryConnector(), files: createFileConnector({ window: {} as never }), newPlanTexts: TEXTS })
  const ids = (p: SignaleringsplanPayload): string[] => [
    p.kop.id,
    ...p.fasen.flatMap((f) => [f.id, ...LIJSTEN.flatMap((l) => f[l].map((i) => i.id))]),
    ...p.contacten.flatMap((c) => [c.id, ...c.faseIds]),
  ]

  it.each(STARTSJABLONEN)('%s: krijgt nieuwe id`s en laat het sjabloon ongewijzigd', (naam) => {
    const env = startsjabloon(naam)
    const voor = structuredClone(env)
    const s = sessie()
    const a = s.newPlanFromTemplate(env)
    const b = s.newPlanFromTemplate(env)
    expect(env).toEqual(voor)
    const sjabloonIds = new Set([...ids(env.payload as SignaleringsplanPayload), env.id])
    for (const doc of [a, b]) {
      expect(sjabloonIds.has(doc.meta.envelope.id as string)).toBe(false)
      expect(doc.meta.envelope.kind).not.toBe('template')
      for (const id of ids(doc.plan)) expect(sjabloonIds.has(id), id).toBe(false)
      expect(hasUniqueIds(doc.plan)).toBe(true)
      expect(isValidPayloadV1(doc.plan)).toBe(true)
    }
    // Twee plannen uit hetzelfde sjabloon delen geen id's.
    const eerste = new Set(ids(a.plan))
    expect(ids(b.plan).some((id) => eerste.has(id))).toBe(false)
    // De contactpersonen wijzen naar de nieuwe fasen.
    const faseIds = new Set(b.plan.fasen.map((f) => f.id))
    for (const c of b.plan.contacten) for (const id of c.faseIds) expect(faseIds.has(id)).toBe(true)
  })

  it('geeft telkens een ander sjabloon-id en een plan met de tekst van het sjabloon', () => {
    expect(startsjabloon('volwassen').id).not.toBe(startsjabloon('volwassen').id)
    const doc = sessie().newPlanFromTemplate(startsjabloon('jongere'))
    expect(doc.plan.fasen[0]!.signalen[0]!.html).toContain('<p>')
    expect(doc.plan.kop.voornaam).toBe('')
  })
})
