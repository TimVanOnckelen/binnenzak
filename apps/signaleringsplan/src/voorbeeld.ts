/*
 * Het fictieve voorbeeldplan van het startscherm (#178, startscherm.md §2, B-18).
 *
 * Waarom zo: het voorbeeld moet in één oogopslag als verzonnen herkenbaar zijn, en mag nooit iets
 * bevatten dat op een echte persoon of een echt nummer kan wijzen (ADR-0001). Daarom:
 * - de voornaam is letterlijk "Voorbeeld", zonder achternaam, foto of data;
 * - de items zijn algemene, verzonnen signalen en afspraken;
 * - de contactpersonen hebben alleen een rol en "wanneer bellen", zonder naam en zonder telefoon.
 *   Er bestaat geen officieel fictief nummerbereik voor België dat we kennen; weglaten is de
 *   enige keuze zonder risico op een echt nummer.
 * Het plan wordt in de build gemaakt uit nl-BE.json: niets wordt opgehaald (geen netwerk).
 * De sessie bewaart het nooit (PlanDoc.example), ook niet na ongedaan maken.
 */
import { randomId } from '@binnenzak/core'
import { t } from './i18n'
import type { Fase, Item, SignaleringsplanPayload, Toon } from './format/types'

const html = (sleutel: string) => `<p>${escapeHtml(t(sleutel))}</p>`

/** De teksten komen uit onze eigen catalogus, maar een item is HTML: toch escapen (verdediging in de diepte). */
function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

interface VoorbeeldFase {
  toon: Toon
  naam: string
  omschrijving: string
  signalen: string[]
  doen: string[]
  nietDoen: string[]
  triggers: string[]
}

/** Elke sleutel letterlijk, zodat de i18n-test ze vindt (B-07). */
const FASEN: VoorbeeldFase[] = [
  {
    toon: 'groen',
    naam: 'voorbeeld.groen.naam',
    omschrijving: 'voorbeeld.groen.omschrijving',
    signalen: ['voorbeeld.groen.signaal1', 'voorbeeld.groen.signaal2'],
    doen: ['voorbeeld.groen.doen1', 'voorbeeld.groen.doen2'],
    nietDoen: ['voorbeeld.groen.niet1'],
    triggers: ['voorbeeld.groen.trigger1'],
  },
  {
    toon: 'oranje',
    naam: 'voorbeeld.oranje.naam',
    omschrijving: 'voorbeeld.oranje.omschrijving',
    signalen: ['voorbeeld.oranje.signaal1', 'voorbeeld.oranje.signaal2'],
    doen: ['voorbeeld.oranje.doen1', 'voorbeeld.oranje.doen2'],
    nietDoen: ['voorbeeld.oranje.niet1'],
    triggers: ['voorbeeld.oranje.trigger1'],
  },
  {
    toon: 'rood',
    naam: 'voorbeeld.rood.naam',
    omschrijving: 'voorbeeld.rood.omschrijving',
    signalen: ['voorbeeld.rood.signaal1', 'voorbeeld.rood.signaal2'],
    doen: ['voorbeeld.rood.doen1', 'voorbeeld.rood.doen2'],
    nietDoen: ['voorbeeld.rood.niet1'],
    triggers: ['voorbeeld.rood.trigger1'],
  },
]

/** Het voorbeeldplan, telkens met nieuwe ID's. */
export function examplePlan(newId: () => string = randomId): SignaleringsplanPayload {
  const items = (sleutels: string[]): Item[] => sleutels.map((s) => ({ id: newId(), html: html(s) }))
  const fasen: Fase[] = FASEN.map((f) => ({
    id: newId(),
    naam: t(f.naam),
    toon: f.toon,
    omschrijving: t(f.omschrijving),
    signalen: items(f.signalen),
    doen: items(f.doen),
    nietDoen: items(f.nietDoen),
    triggers: items(f.triggers),
  }))
  return {
    kop: { id: newId(), voornaam: t('voorbeeld.voornaam') },
    fasen,
    contacten: [
      { id: newId(), rol: t('voorbeeld.contact1.rol'), wanneer: t('voorbeeld.contact1.wanneer'), faseIds: [fasen[1]!.id] },
      { id: newId(), rol: t('voorbeeld.contact2.rol'), wanneer: t('voorbeeld.contact2.wanneer'), faseIds: [fasen[2]!.id] },
    ],
  }
}
