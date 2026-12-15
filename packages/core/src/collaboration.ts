/*
 * Opmerkingen en geschiedenis in de envelop (#24, ADR-0003 punt 3 en 7, ADR-0006, architectuur §6.4 laag 1).
 *
 * Puur: geen DOM, geen opslag, geen netwerk. Hier staat alles wat een app nodig heeft om
 * `comments[]` en `history[]` aan te vullen, samen te voegen en weg te laten bij een export.
 *
 * Privacy (ADR-0001): een geschiedenisregel bevat een korte, vaste omschrijving van wat er
 * gebeurde, nooit inhoud uit de payload. De naam in `by` en de tekst van een opmerking zijn wel
 * persoonsgegevens en inhoud. Ze staan overal waar het document staat: in het bestand, in het
 * geheugen en (behalve op een gedeeld toestel, ADR-0007) in de lokale opslag van de browser
 * (IndexedDB). Zolang de toestelsleutel van ADR-0004 er niet is, staan ze daar onversleuteld,
 * net als de rest van het plan. Ze gaan nooit naar een server van ons.
 *
 * ADR-0012 (aanvaard, B-24): bij een versleuteld bestand gaan `history`, `comments` en `lock` mee
 * in de ciphertext. Zolang de versleutelde schrijver van #12 niet op main staat, weigert deze
 * schrijver een versleutelde envelop met die velden (assertNoPlaintextCollaboration).
 */
import { HISTORY_LIMIT, capHistory, type Comment, type Envelope, type HistoryEntry } from './envelope'

const time = (iso: string): number => Date.parse(iso)

/**
 * Vergelijkt twee tijdstippen. Een ongeldig tijdstip (NaN) telt als het oudste: zo blijft de
 * vergelijking een echte volgorde en sorteert een kapotte regel voorspelbaar vooraan.
 */
const byTime = (a: number, b: number): number => {
  const na = Number.isNaN(a)
  const nb = Number.isNaN(b)
  if (na || nb) return na === nb ? 0 : na ? -1 : 1
  return a === b ? 0 : a < b ? -1 : 1
}

/**
 * Oudste eerst, stabiel: regels met hetzelfde tijdstip behouden hun onderlinge volgorde.
 * capHistory gaat uit van die volgorde (de oudste regels worden samengevat), dus elke
 * samenvoeging sorteert eerst.
 */
export function sortHistory(history: readonly HistoryEntry[]): HistoryEntry[] {
  return history
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => byTime(time(a.entry.at), time(b.entry.at)) || a.index - b.index)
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
 * Wanneer de status (open of opgelost) van een opmerking het laatst veranderde. Een opmerking
 * zonder `statusAt` (oudere bestanden) telt als "nooit gewijzigd": ze verliest van elke opmerking
 * mét tijdstip, en bij gelijke stand wint "opgelost".
 */
const statusTime = (c: Comment): number => {
  const t = c.statusAt === undefined ? Number.NaN : time(c.statusAt)
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t
}

/** De versie van dezelfde opmerking met de recentste statuswijziging; bij gelijkspel wint "opgelost". */
function newerStatus(a: Comment, b: Comment): Comment {
  const diff = byTime(statusTime(a), statusTime(b))
  if (diff !== 0) return diff > 0 ? a : b
  return b.resolved && !a.resolved ? b : a
}

/**
 * Een grafsteen voor een verwijderde opmerking: zonder tekst en zonder naam (ADR-0001,
 * dataminimalisatie). Waarom een grafsteen en niet gewoon weglaten: samenvoegen maakt een unie op
 * id, dus een opmerking die alleen ontbreekt, komt met haar volledige tekst terug uit elke oudere
 * kopie of de kopie van een collega (#93). De grafsteen onthoudt "deze id is weg" en wint altijd.
 * `nodeId` blijft omdat het schema het vraagt; het is een willekeurige UUID zonder inhoud.
 * `resolved: true` zodat een oudere versie van de app de grafsteen als afgehandeld toont.
 */
const tombstone = (c: Pick<Comment, 'id' | 'nodeId'>, at: string): Comment => ({
  id: c.id,
  nodeId: c.nodeId,
  by: null,
  at,
  text: '',
  resolved: true,
  statusAt: at,
  deleted: true,
})

/**
 * Een grafsteen uit een (onbetrouwbaar) bestand altijd opnieuw opbouwen: zo valt tekst, een naam
 * of een onbekend extra veld dat er toch in staat weg, in plaats van mee te reizen naar ons bestand.
 */
const cleanTombstone = (c: Comment): Comment => tombstone(c, c.statusAt ?? c.at)

/** Bij het openen: elke grafsteen opnieuw opbouwen, zodat tekst of een naam nooit meereist (ADR-0001). */
export const cleanComments = (comments: readonly Comment[]): Comment[] => comments.map((c) => (c.deleted ? cleanTombstone(c) : c))

/**
 * Voegt twee lijsten opmerkingen samen op `id`. Een opmerking verdwijnt nooit bij het
 * samenvoegen, behalve als één kant ze verwijderde: dan wint de grafsteen (`deleted`), ongeacht
 * tijdstippen. Waarom altijd: verwijderen is een bewuste keuze voor dataminimalisatie (ADR-0001)
 * en een id wordt nooit hergebruikt, dus een latere statuswijziging aan de andere kant mag de
 * tekst niet terugbrengen.
 * Bestaat ze aan beide kanten, dan wint de recentste statuswijziging (`statusAt`): wie ze
 * heropende nadat de ander ze oploste, houdt ze open. Zonder tijdstip aan beide kanten telt ze als
 * opgelost zodra één kant ze oploste. De rest (tekst, auteur) komt van `ours`.
 * Volgorde: eerst die van `ours`, dan de nieuwe van `theirs`.
 */
export function mergeComments(ours: readonly Comment[], theirs: readonly Comment[]): Comment[] {
  const byId = new Map(theirs.map((c) => [c.id, c]))
  const merged = ours.map((c) => {
    const other = byId.get(c.id)
    if (c.deleted) return cleanTombstone(c)
    if (other?.deleted) return cleanTombstone(other)
    if (!other) return c
    const winner = newerStatus(c, other)
    if (winner === c) return c
    const next: Comment = { ...c, resolved: winner.resolved }
    if (winner.statusAt !== undefined) next.statusAt = winner.statusAt
    else delete next.statusAt
    return next
  })
  const known = new Set(ours.map((c) => c.id))
  const added: Comment[] = []
  for (const c of theirs) {
    if (known.has(c.id)) continue
    known.add(c.id)
    added.push(c.deleted ? cleanTombstone(c) : c)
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

/** Zet de status van één opmerking en onthoudt wanneer (`at`), zodat samenvoegen de recentste kiest. */
export const setCommentResolved = (comments: readonly Comment[], id: string, resolved: boolean, at?: string): Comment[] =>
  comments.map((c) => (c.id === id ? { ...c, resolved, ...(at !== undefined ? { statusAt: at } : {}) } : c))

/**
 * Verwijdert één opmerking (dataminimalisatie, ADR-0001): ze wordt een grafsteen zonder tekst of
 * naam, met `at` als tijdstip van verwijderen. Andere opmerkingen blijven. Toon de lijst altijd via
 * visibleComments.
 */
export const removeComment = (comments: readonly Comment[], id: string, at: string): Comment[] =>
  comments.map((c) => (c.id === id ? tombstone(c, at) : c))

/** De opmerkingen die een gebruiker ziet: zonder grafstenen. */
export const visibleComments = (comments: readonly Comment[]): Comment[] => comments.filter((c) => !c.deleted)

/** Opmerkingen waarvan het onderdeel niet meer in de payload staat (verwijderd of verplaatst naar een ander bestand). */
export const orphanComments = (comments: readonly Comment[], nodeIds: ReadonlySet<string>): Comment[] =>
  visibleComments(comments).filter((c) => !nodeIds.has(c.nodeId))

/**
 * Kopie van een envelop voor iemand buiten het team (#24): zonder opmerkingen, geschiedenis en
 * slot (`lock.by` is een naam, ADR-0001), en met een nieuwe id zodat de kopie niet te koppelen is
 * aan het werkbestand van het team. De originele envelop verandert niet.
 */
export const withoutCollaboration = <T extends Envelope>(env: T): T => ({ ...env, id: globalThis.crypto.randomUUID(), lock: null, history: [], comments: [] })

/**
 * Waarom: een gebruiker die een versleuteld bestand krijgt, mag erop rekenen dat niemand zonder
 * sleutel de opmerkingen of de namen van begeleiders leest. ADR-0003 zet `history`, `comments` en
 * `lock` buiten de payload, dus die zouden als platte tekst naast de ciphertext staan. Zolang er
 * ADR-0012 (aanvaard) zegt: die velden gaan mee in de ciphertext. Deze controle vangt een schrijver
 * die dat (nog) niet doet: liever een fout dan een bestand dat versleuteld lijkt en het niet is.
 *
 * De fout bevat geen inhoud, namen of aantallen (ADR-0001, spec §7).
 */
export function assertNoPlaintextCollaboration(env: Pick<Envelope, 'encryption' | 'history' | 'comments' | 'lock'>): void {
  if (env.encryption === null || env.encryption === undefined) return
  const hasHistory = Array.isArray(env.history) && env.history.length > 0
  // Een grafsteen (`deleted`) draagt geen tekst of naam en telt dus niet als inhoud.
  const hasComments = Array.isArray(env.comments) && env.comments.some((c) => !(c as { deleted?: unknown }).deleted)
  const hasLock = env.lock !== null && env.lock !== undefined
  if (!hasHistory && !hasComments && !hasLock) return
  const error = new Error('Opmerkingen, geschiedenis of lock zouden leesbaar naast een versleutelde payload staan.')
  error.name = 'PlaintextCollaborationError'
  throw error
}
