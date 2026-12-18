/*
 * Geschiedenis en opmerkingen van een Signaleringsplan (#178, spec §5.1, ADR-0012). Puur: geen DOM,
 * geen opslag, geen netwerk. De bouwstenen (appendHistory, newComment, ...) komen uit
 * @binnenzak/core, net als in Gezinsplan; hier staat alleen wat bij dit inhoudsmodel hoort.
 *
 * Privacy (ADR-0001, spec §5.1): een geschiedenisregel is altijd `{ by, at, summary }` en
 * `summary` komt uitsluitend uit de vaste lijst zinnen hieronder (i18n). Waarom geen vrije tekst,
 * ook niet "Fase 'Rood' verwijderd": de geschiedenis reist mee in elk bestand en in de lokale
 * opslag, en een fasenaam, item of contactnaam zegt al iets over de cliënt of een derde. Zo kan
 * geen enkel codepad inhoud in een regel krijgen: noteEdit krijgt een soort, nooit een tekst.
 *
 * De naam in `by` en de tekst van een opmerking zijn wel persoonsgegevens. Ze staan alleen waar
 * het plan zelf staat: in het bestand (bij een versleuteld bestand in de ciphertext, ADR-0012),
 * versleuteld in de lokale opslag (ADR-0004) en in het geheugen. Nooit in een log of de diagnose.
 */
import { appendHistory, type Comment, type HistoryEntry } from '@binnenzak/core'
import { t } from './i18n'
import type { PlanMeta } from './format/signaleringsplan'
import { LIJSTEN, type Lijst, type SignaleringsplanPayload } from './format/types'

/**
 * Wat een bewerking was, voor de geschiedenis. `weergave` is geen bewerking van de inhoud (spec
 * §5.1): geen regel en geen verlenging van een bestaande regel, wel een undo-stap.
 */
export type EditSoort = 'bewerkt' | 'faseToegevoegd' | 'faseVerwijderd' | 'contact' | 'weergave'
/** Wat een wijziging uit de editor was: de soort voor de geschiedenis en het veld voor het samenvoegen van undo-stappen. */
export interface EditInfo {
  soort: EditSoort
  /** Hetzelfde veld (bv. `item:<id>`): opeenvolgende wijzigingen binnen COALESCE_MS van usePlan zijn één stap. */
  key?: string
}

export type CommentSoort = 'opmerkingGeplaatst' | 'opmerkingOpgelost' | 'opmerkingHeropend' | 'opmerkingVerwijderd'

/**
 * De enige zinnen die in `summary` mogen komen. De eerste vier staan letterlijk in spec §5.1; de
 * opmerkingzinnen zijn dezelfde als in Gezinsplan (open vraag 3 aan de PO). "Samengevoegd" komt
 * met het samenvoegscherm (#23).
 */
export const SOORTEN: Readonly<Record<Exclude<EditSoort, 'weergave'> | CommentSoort, string>> = Object.freeze({
  bewerkt: 'geschiedenis.bewerkt',
  faseToegevoegd: 'geschiedenis.faseToegevoegd',
  faseVerwijderd: 'geschiedenis.faseVerwijderd',
  contact: 'geschiedenis.contact',
  opmerkingGeplaatst: 'geschiedenis.opmerkingGeplaatst',
  opmerkingOpgelost: 'geschiedenis.opmerkingOpgelost',
  opmerkingHeropend: 'geschiedenis.opmerkingHeropend',
  opmerkingVerwijderd: 'geschiedenis.opmerkingVerwijderd',
})

/** De vaste zin van een soort, in de taal van de app. */
export const summaryOf = (soort: keyof typeof SOORTEN): string => t(SOORTEN[soort])

/** Alle toegelaten zinnen (voor tests en controles). */
export const allowedSummaries = (): Set<string> => new Set((Object.keys(SOORTEN) as (keyof typeof SOORTEN)[]).map(summaryOf))

/** Bewerkingen binnen dit venster, door dezelfde auteur en met dezelfde zin, zijn één regel (zoals Gezinsplan). */
export const EDIT_ENTRY_MS = 30 * 60 * 1000

/** Hoogstens zoveel tekens in een opmerking (zoals het paneel, COMMENT_MAX in @binnenzak/ui). */
export const COMMENT_MAX = 2000

/** Hoogstens zoveel tekens in de naam van de auteur. */
export const AUTHOR_MAX = 100

const listOf = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

export const historyOf = (meta: PlanMeta): HistoryEntry[] => listOf<HistoryEntry>(meta.envelope.history)
export const commentsOf = (meta: PlanMeta): Comment[] => listOf<Comment>(meta.envelope.comments)

export const withCollaboration = (meta: PlanMeta, history: HistoryEntry[], comments: Comment[]): PlanMeta => ({
  ...meta,
  envelope: { ...meta.envelope, history, comments } as PlanMeta['envelope'],
})

/**
 * Noteert dat `by` het plan bewerkte, met de vaste zin van `soort`. Dezelfde auteur en dezelfde
 * zin binnen EDIT_ENTRY_MS verschuift alleen `at`: een regel per bewerkingsronde, niet per toets.
 * `weergave` geeft dezelfde meta terug (geen regel, geen verlenging).
 */
export function noteEdit(meta: PlanMeta, by: string | null, now: Date, soort: EditSoort): PlanMeta {
  if (soort === 'weergave') return meta
  const history = historyOf(meta)
  const summary = summaryOf(soort)
  const last = history[history.length - 1]
  const at = now.toISOString()
  if (last && last.by === by && last.summary === summary && now.getTime() - Date.parse(last.at) < EDIT_ENTRY_MS) {
    return withCollaboration(meta, [...history.slice(0, -1), { ...last, at }], commentsOf(meta))
  }
  return withCollaboration(meta, appendHistory(history, { by, at, summary }), commentsOf(meta))
}

/** Voegt de regel van een opmerking-actie toe (altijd een eigen regel, zoals Gezinsplan). */
export const noteComment = (meta: PlanMeta, by: string | null, now: Date, soort: CommentSoort, comments: Comment[]): PlanMeta =>
  withCollaboration(meta, appendHistory(historyOf(meta), { by, at: now.toISOString(), summary: summaryOf(soort) }), comments)

/** De naam van de auteur zoals hij bewaard wordt: zonder spaties rond, hoogstens 100 tekens, of null. */
export function cleanAuthor(name: unknown): string | null {
  if (typeof name !== 'string') return null
  // Besturingstekens worden spaties: de naam staat in één regel van het bestand en op het scherm.
  // eslint-disable-next-line no-control-regex
  const clean = Array.from(name.replace(/[\u0000-\u001F\u007F]/gu, ' ').trim()).slice(0, AUTHOR_MAX).join('').trim()
  return clean || null
}

/** De ID's waarnaar een opmerking mag verwijzen (spec §5.1): de kop, elke fase, elk item en elke contactpersoon. */
export function nodeIdsOf(plan: SignaleringsplanPayload): Set<string> {
  const ids = new Set<string>([plan.kop.id])
  for (const f of plan.fasen) {
    ids.add(f.id)
    for (const l of LIJSTEN) for (const i of f[l]) ids.add(i.id)
  }
  for (const c of plan.contacten) ids.add(c.id)
  return ids
}

const LIJST_TEKST: Record<Lijst, string> = {
  signalen: 'editor.lijst.signalen',
  doen: 'editor.lijst.doen',
  nietDoen: 'editor.lijst.nietDoen',
  triggers: 'editor.lijst.triggers',
}

/**
 * Een plaats per onderdeel, zonder inhoud: "Plankop", "Fase 2", "Fase 2 · Signalen · punt 3",
 * "Contactpersoon 1". Waarom geen fasenaam of voornaam: het label staat naast opmerkingen in een
 * paneel dat ook op een gedeeld scherm open kan staan, en een plaats volstaat om het onderdeel te
 * vinden. Alleen voor het scherm; nooit in de geschiedenis, een log of de diagnose.
 * In de volgorde van het plan, zodat de keuzelijst het plan volgt.
 */
export function nodePlaces(plan: SignaleringsplanPayload): [string, string][] {
  const places: [string, string][] = [[plan.kop.id, t('opmerkingen.plaats.kop')]]
  plan.fasen.forEach((f, fi) => {
    const fase = fi + 1
    places.push([f.id, t('opmerkingen.plaats.fase', { fase })])
    for (const l of LIJSTEN) {
      f[l].forEach((item, ii) => places.push([item.id, t('opmerkingen.plaats.item', { fase, lijst: t(LIJST_TEKST[l]), punt: ii + 1 })]))
    }
  })
  plan.contacten.forEach((c, ci) => places.push([c.id, t('opmerkingen.plaats.contact', { n: ci + 1 })]))
  return places
}
