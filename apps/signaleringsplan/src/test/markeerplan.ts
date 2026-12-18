/*
 * ALLEEN VOOR TESTS (#178): een volledig plan met een markeertekst in elk veld dat inhoud draagt,
 * en een sessie in het geheugen. Fictieve gegevens; telefoonnummers uit de reeks `+32 000 …` die
 * niet kan bestaan (bestandsformaat.md §10.1). Productiecode importeert dit nooit.
 */
import { vi } from 'vitest'
import { createMemoryConnector, type FileConnector, type LocalStore } from '@binnenzak/connectors'
import { createPlanSession, type PlanSession, type PlanSessionDeps } from '../usePlan'
import type { SignaleringsplanPayload } from '../format/types'

export const M = {
  voornaam: 'MARKEER-Voornaam-Robinmarker',
  achternaam: 'MARKEER-Achternaam-Peetersmarker',
  opgesteldDoor: 'MARKEER-OpgesteldDoor',
  faseNaam: 'MARKEER-Fasenaam',
  omschrijving: 'MARKEER-Omschrijving',
  item: 'MARKEER-Item-Slaat-deur',
  itemNieuw: 'MARKEER-Item-Nieuw',
  rol: 'MARKEER-Rol',
  contactNaam: 'MARKEER-Contact-Mama-Griet',
  telefoon: '+32 000 12 34 56',
  wanneer: 'MARKEER-Wanneer',
  opmerking: 'MARKEER-Opmerking-geheim',
  auteur: 'MARKEER-Auteur-Sofie',
} as const

/** Alle markeerteksten, ook losse stukken die in een samengestelde tekst zouden kunnen opduiken. */
export const ALLE_MARKERINGEN: string[] = [...Object.values(M), 'MARKEER', 'Robinmarker', 'Peetersmarker', 'Griet', 'Sofie', '12 34 56']

export const TEXTS: PlanSessionDeps['newPlanTexts'] = {
  fasen: [
    { naam: 'Groen', omschrijving: 'Rustig' },
    { naam: 'Oranje', omschrijving: 'Spanning' },
    { naam: 'Rood', omschrijving: 'Crisis' },
  ],
}

let n = 0
/** Een geldige, unieke UUID v4 voor tests. */
export const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`

/** Vult een nieuw plan met markeerteksten in elk inhoudsveld. */
export function metMarkeringen(plan: SignaleringsplanPayload): SignaleringsplanPayload {
  const [f0, f1] = plan.fasen
  return {
    ...plan,
    kop: { ...plan.kop, voornaam: M.voornaam, achternaam: M.achternaam, opgesteldDoor: M.opgesteldDoor, opgesteldOp: '2026-12-16', evaluatieOp: '2027-06-16' },
    fasen: plan.fasen.map((f) =>
      f === f0
        ? {
            ...f,
            naam: M.faseNaam,
            omschrijving: M.omschrijving,
            signalen: [{ id: uuid(), html: `<p>${M.item} <strong>${M.item}</strong></p>` }, { id: uuid(), html: '<p>tweede</p>' }],
            doen: [{ id: uuid(), html: `<ul><li><p>${M.item}</p></li></ul>` }],
          }
        : f,
    ),
    contacten: [
      { id: uuid(), rol: M.rol, naam: M.contactNaam, telefoon: M.telefoon, wanneer: M.wanneer, faseIds: [f1!.id] },
    ],
  }
}

export interface TestSession {
  session: PlanSession
  store: LocalStore
  /** Zet de klok van de sessie (ms sinds 1970). */
  setNow: (ms: number) => void
  log: ReturnType<typeof vi.fn>
}

/** Een sessie in het geheugen met een instelbare klok. */
export function testSession(files: FileConnector, store: LocalStore = createMemoryConnector(), start = Date.parse('2026-12-18T09:00:00Z')): TestSession {
  let now = start
  const log = vi.fn()
  const session = createPlanSession({ store, files, newPlanTexts: TEXTS, log, now: () => new Date(now), newId: uuid })
  return { session, store, setNow: (ms) => (now = ms), log }
}
