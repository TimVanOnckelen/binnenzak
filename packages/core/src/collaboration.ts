/*
 * Opmerkingen en geschiedenis in de envelop (#24, ADR-0003 punt 3 en 7, ADR-0006, architectuur §6.4 laag 1).
 *
 * Puur: geen DOM, geen opslag, geen netwerk. Hier staat alles wat een app nodig heeft om
 * `comments[]` en `history[]` aan te vullen, samen te voegen en weg te laten bij een export.
 *
 * Privacy (ADR-0001): een geschiedenisregel bevat een korte, vaste omschrijving van wat er
 * gebeurde, nooit inhoud uit de payload. Opmerkingen zijn wel inhoud: ze leven alleen in het
 * bestand en in het geheugen. Spec §8.7: bij een versleuteld bestand staan ze leesbaar in de
 * envelop; zolang #12 er niet is, opent de lezer zo'n bestand niet.
 */
import { HISTORY_LIMIT, capHistory, type Comment, type Envelope, type HistoryEntry } from './envelope'

const time = (iso: string): number => Date.parse(iso)

/**
 * Oudste eerst, stabiel: regels met hetzelfde tijdstip behouden hun onderlinge volgorde.
 * capHistory gaat uit van die volgorde (de oudste regels worden samengevat), dus elke
 * samenvoeging sorteert eerst.
 */
export function sortHistory(history: readonly HistoryEntry[]): HistoryEntry[] {
  return history
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => time(a.entry.at) - time(b.entry.at) || a.index - b.index)
    .map((x) => x.entry)
}

const historyKey = (e: HistoryEntry): string => JSON.stringify([e.by, e.at, e.summary])

/**
 * Voegt twee geschiedenissen samen: dezelfde regel (zelfde auteur, tijdstip en omschrijving)
 * komt één keer voor, het resultaat is chronologisch en begrensd tot `limit` regels.
 * Kanttekening: een samenvattingsregel van capHistory ("n oudere wijzigingen samengevat") is
 * voor beide kanten een eigen regel; hebben beide bestanden dezelfde oude regels samengevat,
 * dan telt de samenvatting die twee keer. Er gaat dan geen inhoud verloren, alleen het aantal is te hoog.
 */
export function mergeHistory(ours: readonly HistoryEntry[], theirs: readonly HistoryEntry[], limit = HISTORY_LIMIT): HistoryEntry[] {
  const seen = new Set<string>()
  const all: HistoryEntry[] = []
  for (const e of [...ours, ...theirs]) {
    const k = historyKey(e)
    if (seen.has(k)) continue
    seen.add(k)
    all.push(e)
  }
  return capHistory(sortHistory(all), limit)
}

/**
 * Voegt twee lijsten opmerkingen samen op `id`. Een opmerking verdwijnt nooit bij het
 * samenvoegen: wie ze aan één kant toevoegde, houdt ze. Bestaat ze aan beide kanten, dan telt ze
 * als opgelost zodra één kant ze oploste (heropenen is een nieuwe opmerking), de rest komt van `ours`.
 * Volgorde: eerst die van `ours`, dan de nieuwe van `theirs`.
 */
export function mergeComments(ours: readonly Comment[], theirs: readonly Comment[]): Comment[] {
  const byId = new Map(theirs.map((c) => [c.id, c]))
  const merged = ours.map((c) => {
    const other = byId.get(c.id)
    return other && other.resolved && !c.resolved ? { ...c, resolved: true } : c
  })
  const known = new Set(ours.map((c) => c.id))
  const added: Comment[] = []
  for (const c of theirs) {
    if (known.has(c.id)) continue
    known.add(c.id)
    added.push(c)
  }
  return [...merged, ...added]
}

export interface Collaboration {
  history: HistoryEntry[]
  comments: Comment[]
}

/** Samenvoegen van de samenwerkingsvelden van twee versies van hetzelfde bestand. */
export const mergeCollaboration = (ours: Collaboration, theirs: Collaboration): Collaboration => ({
  history: mergeHistory(ours.history, theirs.history),
  comments: mergeComments(ours.comments, theirs.comments),
})

/** Voegt één regel toe aan het einde en begrenst. De regel hoort chronologisch het laatst te komen. */
export const appendHistory = (history: readonly HistoryEntry[], entry: HistoryEntry): HistoryEntry[] =>
  capHistory(sortHistory([...history, entry]))

export interface NewCommentInput {
  nodeId: string
  by: string | null
  at: string
  text: string
}

export const newComment = (input: NewCommentInput, newId: () => string): Comment => ({
  id: newId(),
  nodeId: input.nodeId,
  by: input.by,
  at: input.at,
  text: input.text,
  resolved: false,
})

export const setCommentResolved = (comments: readonly Comment[], id: string, resolved: boolean): Comment[] =>
  comments.map((c) => (c.id === id ? { ...c, resolved } : c))

/** Opmerkingen waarvan het onderdeel niet meer in de payload staat (verwijderd of verplaatst naar een ander bestand). */
export const orphanComments = (comments: readonly Comment[], nodeIds: ReadonlySet<string>): Comment[] =>
  comments.filter((c) => !nodeIds.has(c.nodeId))

/**
 * Kopie van een envelop voor een export die opmerkingen en geschiedenis weglaat (#24). Alles
 * anders blijft, ook onbekende velden. De originele envelop verandert niet.
 */
export const withoutCollaboration = <T extends Envelope>(env: T): T => ({ ...env, history: [], comments: [] })
