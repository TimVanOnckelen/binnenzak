import { describe, expect, it } from 'vitest'
import { parseJsonText } from '@binnenzak/core'
import { fixture } from '../../../../packages/core/src/testkit'
import { CURRENT_SCHEMA_VERSION, openEncryptedText, openText, serializePlan } from './gezinsplan'

/*
 * #172: een bestand van de huidige versie opent zonder migratie en zonder dataverlies, ook na de
 * verhuizing van opslag en versleuteling naar de packages.
 *
 * Waarom een eigen v4-fixture voor het versleutelde bestand: `versleuteld-pbkdf2.binnenzak` heeft
 * schemaVersion 2 en migreert dus altijd. Alleen een versleuteld bestand van de huidige versie
 * bewijst dat openen niets verandert. `versleuteld-v4.binnenzak` is fictief (CC BY 4.0), gemaakt
 * met scripts/maak-versleutelde-fixture.mjs uit `plan-v4.binnenzak`, met dezelfde fixturezin.
 */

const ZIN = 'binnenzak fixture zin één'
const payloadOf = (text: string) => (parseJsonText(text) as { payload: unknown }).payload
const PLAIN = fixture('geldig/plan-v4.binnenzak').text
const ENCRYPTED = fixture('geldig/versleuteld-v4.binnenzak').text

describe('bestanden van de huidige versie (#172)', () => {
  it('de fixtures hebben de huidige schemaVersion', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(4)
    expect((parseJsonText(PLAIN) as { schemaVersion: number }).schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect((parseJsonText(ENCRYPTED) as { schemaVersion: number }).schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
  })

  it('onversleuteld: opent zonder migratie, bewerkbaar, en bewaren en heropenen verliest niets', () => {
    const opened = openText(PLAIN)
    expect(opened.migratedFrom).toBeNull()
    expect(opened.readOnly).toBe(false)
    expect(opened.removedImages).toBe(0)
    const saved = serializePlan(opened.plan, opened.meta)
    expect(payloadOf(saved)).toEqual(payloadOf(PLAIN))
    const again = openText(saved)
    expect(again.migratedFrom).toBeNull()
    expect(again.plan).toEqual(opened.plan)
    expect(again.meta).toEqual(opened.meta)
  })

  it('versleuteld: opent met de fixturezin zonder migratie, met dezelfde payload als het onversleutelde plan', async () => {
    const opened = await openEncryptedText(ENCRYPTED, ZIN)
    expect(opened.migratedFrom).toBeNull()
    expect(opened.readOnly).toBe(false)
    expect(opened.encrypted).toBe(true)
    expect(opened.plan.id).toBe('00000000-0000-4000-8000-000000000172')
    // Inhoudelijk hetzelfde plan als de onversleutelde bron, op het envelop-id na.
    const saved = serializePlan(opened.plan, opened.meta)
    expect(payloadOf(saved)).toEqual(payloadOf(PLAIN))
    // Geschiedenis en opmerking van binnen de versleuteling blijven bewaard.
    expect(opened.meta.envelope.history).toHaveLength(1)
    expect(opened.meta.envelope.comments).toHaveLength(1)
    const again = openText(saved)
    expect(again.migratedFrom).toBeNull()
    expect(again.plan).toEqual(opened.plan)
    expect(again.meta.envelope.history).toEqual(opened.meta.envelope.history)
    expect(again.meta.envelope.comments).toEqual(opened.meta.envelope.comments)
  }, 20_000)
})
