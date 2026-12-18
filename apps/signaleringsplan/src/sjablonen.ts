/*
 * De startsjablonen van Signaleringsplan (#185, B-18, B-64, spec signaleringsplan.md §3.8).
 *
 * Een startsjabloon is een gewone envelop met `kind: "template"`, gebouwd in de browser uit
 * nl-BE.json (B-07): niets wordt opgehaald (geen netwerk, ADR-0001). Een plan eruit maken gaat langs
 * dezelfde weg als een sjabloon uit een bestand (planFromTemplate, S2): nieuwe id's, lege
 * persoonsvelden, het sjabloon zelf blijft onaangeroerd.
 *
 * Inhoud: neutrale, algemene voorbeeldzinnen. Geen namen, e-mailadressen of telefoonnummers (de
 * contactpersonen hebben alleen een rol en "wanneer bellen"), en geen merknaam van een methodiek
 * zolang daar geen juridische goedkeuring voor is (B-18, B-59, Q-04). De test bewaakt dat.
 * Het lege plan is geen sjabloon maar session.newPlan(): drie lege fasen.
 */
import { newEnvelope, randomId, type Envelope } from '@binnenzak/core'
import { t } from './i18n'
import { APP_ID, CURRENT_SCHEMA_VERSION } from './format/signaleringsplan'
import type { Contact, Fase, Item, SignaleringsplanPayload, Toon } from './format/types'

/** De keuzes bij "Nieuw plan", in deze volgorde. `leeg` is geen sjabloon. */
export const STARTKEUZES = ['leeg', 'volwassen', 'jongere'] as const
export type Startkeuze = (typeof STARTKEUZES)[number]
export type Startsjabloon = Exclude<Startkeuze, 'leeg'>
export const STARTSJABLONEN: readonly Startsjabloon[] = ['volwassen', 'jongere']

/** Titel en uitleg van elke keuze. Elke sleutel letterlijk, zodat de i18n-test ze vindt (B-07). */
export const keuzeTeksten = (k: Startkeuze): { titel: string; uitleg: string } => {
  if (k === 'volwassen') return { titel: t('sjabloon.volwassen.titel'), uitleg: t('sjabloon.volwassen.uitleg') }
  if (k === 'jongere') return { titel: t('sjabloon.jongere.titel'), uitleg: t('sjabloon.jongere.uitleg') }
  return { titel: t('sjabloon.leeg.titel'), uitleg: t('sjabloon.leeg.uitleg') }
}

interface SjabloonFase {
  toon: Toon
  naam: string
  omschrijving: string
  signalen: string[]
  doen: string[]
  nietDoen: string[]
  triggers: string[]
}

interface SjabloonContact {
  rol: string
  wanneer: string
  /** Index in de fasen waaraan dit contact hangt. */
  fase: number
}

interface Inhoud {
  fasen: SjabloonFase[]
  contacten: SjabloonContact[]
}

const INHOUD: Record<Startsjabloon, Inhoud> = {
  volwassen: {
    fasen: [
    {
      toon: 'groen',
      naam: 'plan.faseGroen',
      omschrijving: 'sjabloon.volwassen.groen.omschrijving',
      signalen: ['sjabloon.volwassen.groen.signaal1', 'sjabloon.volwassen.groen.signaal2'],
      doen: ['sjabloon.volwassen.groen.doen1', 'sjabloon.volwassen.groen.doen2'],
      nietDoen: ['sjabloon.volwassen.groen.niet1'],
      triggers: ['sjabloon.volwassen.groen.trigger1'],
    },
    {
      toon: 'oranje',
      naam: 'plan.faseOranje',
      omschrijving: 'sjabloon.volwassen.oranje.omschrijving',
      signalen: ['sjabloon.volwassen.oranje.signaal1', 'sjabloon.volwassen.oranje.signaal2'],
      doen: ['sjabloon.volwassen.oranje.doen1', 'sjabloon.volwassen.oranje.doen2'],
      nietDoen: ['sjabloon.volwassen.oranje.niet1'],
      triggers: ['sjabloon.volwassen.oranje.trigger1'],
    },
    {
      toon: 'rood',
      naam: 'plan.faseRood',
      omschrijving: 'sjabloon.volwassen.rood.omschrijving',
      signalen: ['sjabloon.volwassen.rood.signaal1', 'sjabloon.volwassen.rood.signaal2'],
      doen: ['sjabloon.volwassen.rood.doen1', 'sjabloon.volwassen.rood.doen2'],
      nietDoen: ['sjabloon.volwassen.rood.niet1'],
      triggers: ['sjabloon.volwassen.rood.trigger1'],
    },
    ],
    contacten: [
    { rol: 'sjabloon.volwassen.contact1.rol', wanneer: 'sjabloon.volwassen.contact1.wanneer', fase: 1 },
    { rol: 'sjabloon.volwassen.contact2.rol', wanneer: 'sjabloon.volwassen.contact2.wanneer', fase: 2 },
    ],
  },
  jongere: {
    fasen: [
    {
      toon: 'groen',
      naam: 'plan.faseGroen',
      omschrijving: 'sjabloon.jongere.groen.omschrijving',
      signalen: ['sjabloon.jongere.groen.signaal1', 'sjabloon.jongere.groen.signaal2'],
      doen: ['sjabloon.jongere.groen.doen1', 'sjabloon.jongere.groen.doen2'],
      nietDoen: ['sjabloon.jongere.groen.niet1'],
      triggers: ['sjabloon.jongere.groen.trigger1'],
    },
    {
      toon: 'oranje',
      naam: 'plan.faseOranje',
      omschrijving: 'sjabloon.jongere.oranje.omschrijving',
      signalen: ['sjabloon.jongere.oranje.signaal1', 'sjabloon.jongere.oranje.signaal2'],
      doen: ['sjabloon.jongere.oranje.doen1', 'sjabloon.jongere.oranje.doen2'],
      nietDoen: ['sjabloon.jongere.oranje.niet1'],
      triggers: ['sjabloon.jongere.oranje.trigger1'],
    },
    {
      toon: 'rood',
      naam: 'plan.faseRood',
      omschrijving: 'sjabloon.jongere.rood.omschrijving',
      signalen: ['sjabloon.jongere.rood.signaal1', 'sjabloon.jongere.rood.signaal2'],
      doen: ['sjabloon.jongere.rood.doen1', 'sjabloon.jongere.rood.doen2'],
      nietDoen: ['sjabloon.jongere.rood.niet1'],
      triggers: ['sjabloon.jongere.rood.trigger1'],
    },
    ],
    contacten: [
    { rol: 'sjabloon.jongere.contact1.rol', wanneer: 'sjabloon.jongere.contact1.wanneer', fase: 1 },
    { rol: 'sjabloon.jongere.contact2.rol', wanneer: 'sjabloon.jongere.contact2.wanneer', fase: 2 },
    ],
  },
}

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const html = (sleutel: string) => `<p>${escapeHtml(t(sleutel))}</p>`

/**
 * Het sjabloon als envelop (`kind: "template"`), met nieuwe id's bij elke aanroep. De voornaam en
 * de andere persoonsvelden zijn leeg: een sjabloon bevat nooit gegevens van een persoon (§3.8).
 */
export function startsjabloon(naam: Startsjabloon, newId: () => string = randomId, now: () => Date = () => new Date()): Envelope {
  const inhoud = INHOUD[naam]
  const items = (sleutels: string[]): Item[] => sleutels.map((s) => ({ id: newId(), html: html(s) }))
  const fasen: Fase[] = inhoud.fasen.map((f) => ({
    id: newId(),
    naam: t(f.naam),
    toon: f.toon,
    omschrijving: t(f.omschrijving),
    signalen: items(f.signalen),
    doen: items(f.doen),
    nietDoen: items(f.nietDoen),
    triggers: items(f.triggers),
  }))
  const contacten: Contact[] = inhoud.contacten.map((c) => ({
    id: newId(),
    rol: t(c.rol),
    wanneer: t(c.wanneer),
    faseIds: [fasen[c.fase]!.id],
  }))
  const payload: SignaleringsplanPayload = { kop: { id: newId(), voornaam: '' }, fasen, contacten }
  const at = now().toISOString()
  return newEnvelope({ app: APP_ID, schemaVersion: CURRENT_SCHEMA_VERSION, id: newId(), createdAt: at, updatedAt: at, payload, kind: 'template' })
}
