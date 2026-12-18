/*
 * Samenvoegregels van Signaleringsplan (#176): drieweg per stabiele id, tegen de gemeenschappelijke
 * basis. De regels staan in docs/specs/signaleringsplan.md §4.2 tot §4.4; ADR-0003 punt 3 (stabiele
 * id's) en ADR-0006 (automatisch als de wijzigingen elkaar niet raken, anders kiest de gebruiker).
 * Het scherm, de bewaring van de basis, de eTag en `lock` zijn van #23; dit levert alleen de regels.
 *
 * Twee stappen, zodat de gebruiker kan kiezen:
 *   mergePlan(invoer)            -> voorstel, conflicten, overzicht van wat automatisch ging
 *   resolveMerge(resultaat, keus) -> het samengevoegde plan, pas als elk conflict een keuze heeft
 * Beide lopen door dezelfde functie (`bouw`). De lijst conflicten hangt niet af van de keuzes, dus
 * kiezen laat geen nieuwe conflicten verschijnen.
 *
 * Waarom "nooit automatisch" voor elke fase, elk item en elke contactpersoon (§4.3): met vrije fasen
 * (B-62) is "rood" niet betrouwbaar te herkennen, en een fout automatisch overgenomen crisisafspraak
 * is erger dan een extra vraag. Alleen de plankop krijgt een voorselectie en een bulkkeuze. Er is
 * geen enkele regel die naar de toon kijkt (§4.3 punt 5).
 *
 * Privacy (ADR-0001, B-16): samenvoegen gebeurt in het geheugen, op het ontsleutelde plan (B-24,
 * ADR-0012). Geen netwerk, geen opslag, geen log. Het conflictmodel bevat wel inhoud (het scherm van
 * #23 moet beide versies tonen); het blijft in het geheugen. Elke fout is een MergeError met alleen
 * een code: geen inhoud, geen id's, geen aantallen.
 *
 * Onbetrouwbare invoer: elke versie (ook de basis) wordt gekloond, tegen het schema gecontroleerd
 * (isValidPayloadV1, hasUniqueIds) en door de sanitizer gehaald vóór er iets vergeleken wordt.
 * `item.html` wordt dus altijd na de sanitizer vergeleken (§4.2), en een conflict bevat nooit HTML
 * van buiten de sanitizer.
 *
 * Prototype-vervuiling (§10 punt 5): `Map` en `Set` per id; objecten met sleutels uit het bestand
 * alleen via Object.fromEntries en Object.entries (eigen sleutels, CreateDataProperty). Nooit
 * `obj[key] =`, Object.assign of een eigen deep-merge.
 */
import {
  GEEN_BASIS,
  hasOwn,
  isObject,
  mergeCollaboration,
  mergeIdSet,
  mergeOrder,
  mergeScalar,
  type Basis,
  type Comment,
  type HistoryEntry,
  type JsonObject,
  type Keuze,
} from '@binnenzak/core'
import { visibleText } from '@binnenzak/richtext'
import { CONTACT_KEYS, FASE_KEYS, ITEM_KEYS, KOP_KEYS, PAYLOAD_KEYS, normalizePayloadView, sanitizeItems, type PlanMeta } from './signaleringsplan'
import { hasUniqueIds, isValidPayloadV1 } from './validate'
import { LIJSTEN, SCHEMA_LIMITS, type Contact, type Fase, type Item, type Lijst, type SignaleringsplanPayload } from './types'

export type { Keuze }

/* ---------- publieke typen ---------- */

/**
 * - `ongeldig`: een versie haalt het schema niet, of het resultaat zou het schema niet halen.
 * - `open-conflict`: een conflict zonder voorselectie heeft nog geen keuze (§4.3 punt 3).
 * - `ongeldige-keuze`: een keuze past niet bij het soort conflict (bv. `behouden` voor een tekst).
 * - `geen-fasen`: de keuzes laten geen enkele fase over (bv. "Fase verwijderen" of "Weglaten" voor
 *   elke fase die nog kon blijven). Als beide kanten elk een andere fase verwijderden (F2), vraagt
 *   het conflict `laatsteFase` welke fase blijft (B-68); daar is deze code alleen verdediging.
 * - `boven-limiet`: het resultaat komt boven een schemalimiet van §3.3 (meer dan 12 fasen, 40
 *   items in een lijst of 40 contactpersonen). Kan alleen als minstens één versie al boven de
 *   editorlimiet zat. Een eigen code, zodat #23 kan zeggen wat er mis is in plaats van "beschadigd".
 */
export type MergeErrorCode = 'ongeldig' | 'open-conflict' | 'ongeldige-keuze' | 'geen-fasen' | 'boven-limiet'

/** Fout bij samenvoegen. De boodschap is alleen de code (ADR-0001, B-16). */
export class MergeError extends Error {
  readonly code: MergeErrorCode
  constructor(code: MergeErrorCode) {
    super(`samenvoegen: ${code}`)
    this.name = 'MergeError'
    this.code = code
  }
}

export interface MergeInput {
  /** De gemeenschappelijke versie, of `null` als er geen is (A4: elk verschil is dan een conflict). */
  basis: SignaleringsplanPayload | null
  mijn: SignaleringsplanPayload
  ander: SignaleringsplanPayload
  /** Envelop-`updatedAt` van beide kanten; alleen voor regel W (de weergave). */
  mijnUpdatedAt: string
  anderUpdatedAt: string
}

export type ConflictSoort = 'scalair' | 'bestaan' | 'volgorde' | 'plaats' | 'geenBasis' | 'laatsteFase'
export type Onderdeel = 'kop' | 'fase' | 'item' | 'contact'

/** De plaats van een item: het paar (fase-id, lijst) (§4.2). */
export interface Plaats {
  faseId: string
  lijst: Lijst
}

/**
 * Eén conflict voor het samenvoegscherm van #23.
 * - `scalair`: één veld (A3, of A4 zonder basis). `mijn`/`ander` zijn de waarden (bij `item.html`
 *   de gesaneerde HTML). Keuze `mijn` of `ander`.
 * - `bestaan`: verwijderd tegenover gewijzigd (F3). `geenBasis`: alleen aan één kant, zonder basis
 *   (A4). `mijn`/`ander` zijn het onderdeel of `null` (bij een fase: met haar items, als één keuze).
 *   Keuze `behouden` of `weglaten`.
 * - `volgorde`: V2. `mijn`/`ander` zijn de volledige volgorde van id's bij elke keuze.
 * - `plaats`: een item naar verschillende plaatsen. `mijn`/`ander` zijn een Plaats.
 * - `laatsteFase`: elke kant verwijderde een andere fase zonder de fase die hij hield te raken (F2
 *   aan beide kanten), zodat er geen fase zou overblijven (B-68). `mijn`/`ander` zijn de fasen die
 *   elke kant hield, met hun items. Keuze `mijn` of `ander`: die fasen blijven. Id `laatsteFase`.
 * `voorselectie` en `bulk` zijn alleen voor de plankop gezet (§4.3 punt 4).
 */
export interface PlanConflict {
  /** Deterministisch: soort, onderdeel, id en veld. Dezelfde invoer geeft dezelfde id's. */
  id: string
  soort: ConflictSoort
  onderdeel: Onderdeel
  /** `null` voor de volgorde van de fasen, de contactpersonen of een lijst. */
  onderdeelId: string | null
  /** De fase waar het conflict bij hoort, voor het overzicht per fase; `null` voor kop en contactpersonen. */
  faseId: string | null
  /** Het veld (`naam`, `html`, …) of, bij de volgorde van een lijst, de naam van de lijst. */
  veld: string | null
  mijn: unknown
  ander: unknown
  voorselectie: 'mijn' | null
  bulk: boolean
  /** Bij `item.html`: de zichtbare tekst is gelijk, alleen de opmaak verschilt ("Zelfde tekst, andere opmaak"). */
  alleenOpmaak: boolean
}

/**
 * Eén wijziging die automatisch overgenomen werd (A1, F1, F2, V1, plaats, faseIds), voor het
 * overzicht per fase (§4.3). Zonder inhoud: alleen id's en veldnamen. `view` staat er nooit in (W).
 */
export interface AutoWijziging {
  soort: 'veld' | 'toegevoegd' | 'verwijderd' | 'volgorde' | 'plaats' | 'faseIds'
  onderdeel: Onderdeel
  onderdeelId: string | null
  faseId: string | null
  veld: string | null
  /** De kant die de wijziging maakte. */
  kant: 'mijn' | 'ander'
}

export interface MergeResult {
  /**
   * Voorlopig plan om te tonen. Op de plaats van een conflict zonder keuze staat de versie van mijn
   * (of het onderdeel, bij behouden/weglaten): dat is een voorbeeld, geen keuze. Afronden kan alleen
   * met resolveMerge.
   */
  readonly voorstel: SignaleringsplanPayload
  readonly conflicten: readonly PlanConflict[]
  readonly automatisch: readonly AutoWijziging[]
  /**
   * Het voorstel komt boven een schemalimiet (§3.3). resolveMerge geeft dan `boven-limiet`, tenzij
   * de keuzes (weglaten, een plaats) het aantal laten zakken. Zo kan #23 het vóór het kiezen melden.
   */
  readonly bovenLimiet: boolean
}

/* ---------- invoer lezen ---------- */

interface Versie {
  plan: SignaleringsplanPayload
  fasen: Map<string, Fase>
  items: Map<string, { item: Item; plaats: Plaats }>
  contacten: Map<string, Contact>
}

interface Invoer {
  basis: Versie | null
  mijn: Versie
  ander: Versie
  mijnTijd: number
  anderTijd: number
}

/** Een diepe kopie van JSON-gegevens. JSON.parse maakt van `__proto__` een gewone eigen sleutel. */
const kloon = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T))

/**
 * Eén versie lezen zoals de lezer een bestand leest: kopie (zodat een latere wijziging door de
 * oproeper niets verandert), onbekende `view` weg, schema, unieke id's, sanitizer, schema.
 */
function leesVersie(p: unknown): Versie {
  if (!isObject(p)) throw new MergeError('ongeldig')
  const kopie = normalizePayloadView(kloon(p))
  if (!isValidPayloadV1(kopie) || !hasUniqueIds(kopie)) throw new MergeError('ongeldig')
  const plan = sanitizeItems(kopie as SignaleringsplanPayload)
  if (!isValidPayloadV1(plan)) throw new MergeError('ongeldig')

  const fasen = new Map<string, Fase>()
  const items = new Map<string, { item: Item; plaats: Plaats }>()
  for (const fase of plan.fasen) {
    fasen.set(fase.id, fase)
    for (const lijst of LIJSTEN) for (const item of fase[lijst]) items.set(item.id, { item, plaats: { faseId: fase.id, lijst } })
  }
  return { plan, fasen, items, contacten: new Map(plan.contacten.map((c) => [c.id, c])) }
}

/** Een ongeldig tijdstip telt als het oudste, zoals in collaboration.ts. */
const tijd = (s: unknown): number => (typeof s === 'string' ? Date.parse(s) : Number.NaN)

function leesInvoer(input: MergeInput): Invoer {
  if (!isObject(input)) throw new MergeError('ongeldig')
  return {
    basis: input.basis === null ? null : leesVersie(input.basis),
    mijn: leesVersie(input.mijn),
    ander: leesVersie(input.ander),
    mijnTijd: tijd(input.mijnUpdatedAt),
    anderTijd: tijd(input.anderUpdatedAt),
  }
}

/* ---------- hulpjes ---------- */

/** Een bekend veld, alleen als eigen sleutel: een geërfde waarde telt nooit als veld van het bestand. */
const veld = (o: object, k: string): unknown => (hasOwn(o, k) ? (o as JsonObject)[k] : undefined)

const uniek = (ids: readonly string[]) => [...new Set(ids)]

/**
 * Vaste tekstvorm van JSON-gegevens, met gesorteerde sleutels, om "gewijzigd tegenover de basis" te
 * bepalen. Via Object.entries: `o['__proto__']` zou het prototype lezen in plaats van het veld.
 */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`
  if (isObject(v))
    return `{${Object.entries(v)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, x]) => `${JSON.stringify(k)}:${canon(x)}`)
      .join(',')}}`
  return JSON.stringify(v) ?? 'undefined'
}

const zelfdePlaats = (x: Plaats, y: Plaats) => x.faseId === y.faseId && x.lijst === y.lijst

/**
 * Bekende velden (zonder `undefined`), daarna de onbekende sleutels: eerst die van mijn, dan die
 * alleen de ander heeft (§4.2 "Onbekende velden"). Een onbekende sleutel met een andere waarde aan
 * beide kanten: mijn, zonder conflictvraag, want de app mag onbekende velden niet tonen (§3.5).
 */
function metOnbekend(bekend: [string, unknown][], mijn: object | null, ander: object | null, keys: readonly string[]): JsonObject {
  const entries = bekend.filter(([, v]) => v !== undefined)
  const gezien = new Set(keys)
  for (const bron of [mijn, ander])
    if (bron)
      for (const [k, v] of Object.entries(bron))
        if (!gezien.has(k)) {
          gezien.add(k)
          entries.push([k, v])
        }
  return Object.fromEntries(entries)
}

/* ---------- de samenvoeging ---------- */

type Kiezer = (c: PlanConflict) => Keuze

interface Ctx {
  kies: Kiezer
  conflicten: PlanConflict[]
  automatisch: AutoWijziging[]
}

type NieuwConflict = Pick<PlanConflict, 'soort' | 'onderdeel' | 'onderdeelId' | 'faseId' | 'veld' | 'mijn' | 'ander'> & { alleenOpmaak?: boolean }

function conflictId(c: NieuwConflict): string {
  if (c.soort === 'laatsteFase') return 'laatsteFase'
  if (c.soort === 'volgorde') return c.faseId === null ? `volgorde:${c.onderdeel === 'contact' ? 'contacten' : 'fasen'}` : `volgorde:${c.faseId}:${c.veld}`
  return [c.soort, c.onderdeel, c.onderdeelId, ...(c.veld === null ? [] : [c.veld])].join(':')
}

/** Registreert een conflict en vraagt de keuze. Alleen de plankop krijgt een voorselectie (§4.3). */
function conflict(ctx: Ctx, c: NieuwConflict): Keuze {
  const kop = c.onderdeel === 'kop'
  const volledig: PlanConflict = {
    id: conflictId(c),
    soort: c.soort,
    onderdeel: c.onderdeel,
    onderdeelId: c.onderdeelId,
    faseId: c.faseId,
    veld: c.veld,
    // Een kopie: wat het scherm met het conflict doet, raakt de bewaarde invoer niet.
    mijn: kloon(c.mijn),
    ander: kloon(c.ander),
    voorselectie: kop ? 'mijn' : null,
    bulk: kop,
    alleenOpmaak: c.alleenOpmaak ?? false,
  }
  ctx.conflicten.push(volledig)
  return ctx.kies(volledig)
}

const auto = (ctx: Ctx, w: AutoWijziging) => void ctx.automatisch.push(w)

/**
 * De standaardwaarde van een optioneel veld (§3.3 "nee (standaard …)"). Waarom: een bestand dat het
 * veld weglaat en een dat de standaard uitschrijft, zeggen hetzelfde. Zonder dit gaf een andere
 * versie van de app een schijnwijziging of zelfs een conflict waar niemand iets wijzigde. Alleen
 * voor het vergelijken: de waarde zelf (ontbrekend of uitgeschreven) blijft zoals de winnaar ze had,
 * zodat merge(b, A, A) byte-gelijk A blijft.
 */
const STANDAARD = new Map<string, unknown>([
  ['kop.achternaam', ''],
  ['kop.foto', null],
  ['kop.opgesteldOp', null],
  ['kop.evaluatieOp', null],
  ['kop.opgesteldDoor', ''],
  ['fase.omschrijving', ''],
  ['contact.naam', ''],
  ['contact.telefoon', ''],
  ['contact.wanneer', ''],
])

function gelijkMetStandaard(onderdeel: Onderdeel, veldNaam: string): (x: unknown, y: unknown) => boolean {
  const sleutel = `${onderdeel}.${veldNaam}`
  if (!STANDAARD.has(sleutel)) return Object.is
  const std = STANDAARD.get(sleutel)
  return (x, y) => Object.is(x === undefined ? std : x, y === undefined ? std : y)
}

/** Eén veld: A1 tot A4 via core. Een eenzijdige wijziging komt in het overzicht. */
function scalair<T>(
  ctx: Ctx,
  plaats: { onderdeel: Onderdeel; onderdeelId: string; faseId: string | null; veld: string },
  basis: Basis<T>,
  mijn: T,
  ander: T,
  extra?: () => { alleenOpmaak: boolean },
): T {
  const r = mergeScalar(basis, mijn, ander, gelijkMetStandaard(plaats.onderdeel, plaats.veld))
  if (!r.conflict) {
    if (r.kant === 'mijn' || r.kant === 'ander') auto(ctx, { soort: 'veld', ...plaats, kant: r.kant })
    return r.waarde
  }
  const keuze = conflict(ctx, { soort: 'scalair', ...plaats, mijn, ander, ...extra?.() })
  return keuze === 'ander' ? ander : mijn
}

/**
 * Bestaat een onderdeel dat maar aan één kant staat (F1 tot F3, A4)?
 * - geen basis: conflict `geenBasis` (behouden of weglaten);
 * - niet in de basis: nieuw aan die kant, dus erbij (F1);
 * - wel in de basis, en aan die kant niets gewijzigd: de andere kant verwijderde het (F2);
 * - wel in de basis en gewijzigd: conflict `bestaan` (F3).
 */
function bestaat(
  ctx: Ctx,
  o: { onderdeel: Onderdeel; onderdeelId: string; faseId: string | null; kant: 'mijn' | 'ander'; heeftBasis: boolean; inBasis: boolean; gewijzigd: () => boolean; waarde: unknown },
): boolean {
  const plaats = { onderdeel: o.onderdeel, onderdeelId: o.onderdeelId, faseId: o.faseId, veld: null }
  const waarden = { mijn: o.kant === 'mijn' ? o.waarde : null, ander: o.kant === 'ander' ? o.waarde : null }
  if (!o.heeftBasis) return conflict(ctx, { soort: 'geenBasis', ...plaats, ...waarden }) === 'behouden'
  if (!o.inBasis) {
    auto(ctx, { soort: 'toegevoegd', ...plaats, kant: o.kant })
    return true
  }
  if (!o.gewijzigd()) {
    auto(ctx, { soort: 'verwijderd', ...plaats, kant: o.kant === 'mijn' ? 'ander' : 'mijn' })
    return false
  }
  return conflict(ctx, { soort: 'bestaan', ...plaats, ...waarden }) === 'behouden'
}

/**
 * F3 voor een fase: "iets gewijzigd in de fase of in een van haar items (ook een item toegevoegd of
 * erin geplaatst)", en (F2) "verwijzende contactpersonen". Bewust ruim: elk verschil met de basis in
 * de fase (ook volgorde, een item eruit gehaald of een onbekend veld), en elke contactpersoon die naar
 * de fase verwijst en nieuw of gewijzigd is, of de fase pas aan zijn `faseIds` kreeg. Waarom ruim:
 * te ruim kost een extra vraag; te krap verwijdert stil werk van een collega in een crisisplan.
 */
function faseGewijzigd(basis: Versie, kant: Versie, faseId: string): boolean {
  if (canon(kant.fasen.get(faseId)) !== canon(basis.fasen.get(faseId))) return true
  return kant.plan.contacten.some((c) => {
    if (!c.faseIds.includes(faseId)) return false
    const oud = basis.contacten.get(c.id)
    return oud === undefined || canon(c) !== canon(oud)
  })
}

const lijstIds = (v: Versie, faseId: string, lijst: Lijst): string[] => (v.fasen.get(faseId)?.[lijst] ?? []).map((x) => x.id)

/** Een volgorde (V1 tot V3) met een eventueel V2-conflict. */
function volgorde(
  ctx: Ctx,
  plaats: { onderdeel: Onderdeel; faseId: string | null; veld: string | null },
  basis: string[] | null,
  mijn: string[],
  ander: string[],
  resultaat: ReadonlySet<string>,
): string[] {
  const r = mergeOrder(basis, mijn, ander, resultaat)
  if (!r.conflict) {
    if (r.kant === 'mijn' || r.kant === 'ander') auto(ctx, { soort: 'volgorde', ...plaats, onderdeelId: null, kant: r.kant })
    return r.volgorde
  }
  return conflict(ctx, { soort: 'volgorde', ...plaats, onderdeelId: null, mijn: r.mijn, ander: r.ander }) === 'ander' ? r.ander : r.mijn
}

/**
 * Regel W (§4.2): de weergave is geen inhoud (B-56). Wijzigde maar één kant ze: die kant (A1).
 * Anders, of zonder basis: de kant met de latere envelop-`updatedAt`; bij gelijke tijd mijn. Een
 * ontbrekende `view` telt als `bord`, maar de vorm (ontbrekend of `"bord"`) komt van de winnaar,
 * zodat een plan waarin niemand de weergave koos, ook na samenvoegen geen `view` heeft. Nooit een
 * conflict en nooit in het overzicht.
 */
function weergave(inv: Invoer): unknown {
  const norm = (p: SignaleringsplanPayload) => p.view ?? 'bord'
  const r = mergeScalar(inv.basis === null ? GEEN_BASIS : norm(inv.basis.plan), norm(inv.mijn.plan), norm(inv.ander.plan))
  const vanAnder = r.conflict ? !Number.isNaN(inv.anderTijd) && (Number.isNaN(inv.mijnTijd) || inv.anderTijd > inv.mijnTijd) : r.kant === 'ander'
  return veld(vanAnder ? inv.ander.plan : inv.mijn.plan, 'view')
}

interface Bouwsel {
  payload: SignaleringsplanPayload
  conflicten: PlanConflict[]
  automatisch: AutoWijziging[]
}

/** De samenvoeging zelf. `kies` beslist elk conflict; zie mergePlan en resolveMerge. */
function bouw(inv: Invoer, kies: Kiezer): Bouwsel {
  const ctx: Ctx = { kies, conflicten: [], automatisch: [] }
  const { basis, mijn, ander } = inv
  const heeftBasis = basis !== null
  const tegenover = (kant: 'mijn' | 'ander') => (kant === 'mijn' ? ander : mijn)

  /* --- plankop: scalairen, met voorselectie (§4.3 punt 4) --- */
  const mk = mijn.plan.kop
  const ak = ander.plan.kop
  const kopVelden = KOP_KEYS.filter((k) => k !== 'id').map((k): [string, unknown] => [
    k,
    scalair(ctx, { onderdeel: 'kop', onderdeelId: mk.id, faseId: null, veld: k }, heeftBasis ? veld(basis.plan.kop, k) : GEEN_BASIS, veld(mk, k), veld(ak, k)),
  ])
  const kop = metOnbekend([['id', mk.id], ...kopVelden], mk, ak, KOP_KEYS)

  /* --- fasen: bestaan (F1 tot F3, A4) --- */
  const faseUnie = uniek([...mijn.fasen.keys(), ...ander.fasen.keys()])
  const fasenIn = new Set<string>()

  // B-68 punt 2 (PO, 2026-12-17): geen enkele fase staat aan beide kanten, en elke fase is een F2
  // (in de basis, door de ene kant verwijderd, door de andere niet geraakt). Dan zou F2 elke fase
  // verwijderen en blijft er geen over. In plaats van een fout vraagt één conflict welke fasen
  // blijven: die van mijn of die van de ander. Zonder voorselectie en zonder bulk, zoals elk
  // faseconflict (B-66). Waarom per kant en niet per fase: zo kan de keuze nooit alles weglaten.
  // Waarom deze test los van de keuzes: de lijst conflicten mag niet van de keuzes afhangen.
  const eigenKant = (fid: string) => (mijn.fasen.has(fid) ? mijn : ander)
  const laatsteFase =
    heeftBasis &&
    faseUnie.every((fid) => !(mijn.fasen.has(fid) && ander.fasen.has(fid)) && basis.fasen.has(fid) && !faseGewijzigd(basis, eigenKant(fid), fid))
  if (laatsteFase) {
    const keuze = conflict(ctx, {
      soort: 'laatsteFase',
      onderdeel: 'fase',
      onderdeelId: null,
      faseId: null,
      veld: null,
      mijn: mijn.plan.fasen,
      ander: ander.plan.fasen,
    })
    // De fasen van de andere kant vallen weg (F2). Niet in het overzicht "automatisch": dat hangt
    // dan van de keuze af, en het conflict toont ze al.
    const blijft = keuze === 'ander' ? ander : mijn
    for (const fid of faseUnie) if (blijft.fasen.has(fid)) fasenIn.add(fid)
  }

  for (const fid of laatsteFase ? [] : faseUnie) {
    const m = mijn.fasen.get(fid)
    const a = ander.fasen.get(fid)
    if (m && a) {
      fasenIn.add(fid)
      continue
    }
    const kant = m ? 'mijn' : 'ander'
    const eigen = m ? mijn : ander
    const blijft = bestaat(ctx, {
      onderdeel: 'fase',
      onderdeelId: fid,
      faseId: fid,
      kant,
      heeftBasis,
      inBasis: basis?.fasen.has(fid) ?? false,
      gewijzigd: () => faseGewijzigd(basis as Versie, eigen, fid),
      waarde: m ?? a,
    })
    if (blijft) fasenIn.add(fid)
  }

  /* --- fasen: velden (A1 tot A3, A5) --- */
  const faseVelden = new Map<string, JsonObject>()
  for (const fid of fasenIn) {
    const m = mijn.fasen.get(fid)
    const a = ander.fasen.get(fid)
    const b = basis?.fasen.get(fid)
    const velden = ['naam', 'toon', 'omschrijving'].map((k): [string, unknown] => {
      if (!m || !a) return [k, veld((m ?? a) as Fase, k)]
      return [k, scalair(ctx, { onderdeel: 'fase', onderdeelId: fid, faseId: fid, veld: k }, b ? veld(b, k) : GEEN_BASIS, veld(m, k), veld(a, k))]
    })
    faseVelden.set(fid, metOnbekend([['id', fid], ...velden], m ?? null, a ?? null, FASE_KEYS))
  }

  /* --- items: bestaan, html en plaats --- */
  const geplaatst = new Map<string, { item: JsonObject; plaats: Plaats }>()
  for (const iid of uniek([...mijn.items.keys(), ...ander.items.keys()])) {
    const m = mijn.items.get(iid)
    const a = ander.items.get(iid)
    const b = basis?.items.get(iid)

    if (m && a) {
      const html = scalair(
        ctx,
        { onderdeel: 'item', onderdeelId: iid, faseId: m.plaats.faseId, veld: 'html' },
        b ? b.item.html : GEEN_BASIS,
        m.item.html,
        a.item.html,
        // Zichtbare tekst van de gesaneerde HTML (§3.3.1): "Zelfde tekst, andere opmaak".
        () => ({ alleenOpmaak: visibleText(m.item.html) === visibleText(a.item.html) }),
      )
      const r = mergeScalar<Plaats>(b ? b.plaats : GEEN_BASIS, m.plaats, a.plaats, zelfdePlaats)
      let plaats: Plaats
      let reserve: Plaats | null
      if (!r.conflict) {
        plaats = r.waarde
        reserve = r.kant === 'mijn' ? a.plaats : r.kant === 'ander' ? m.plaats : null
        if (r.kant === 'mijn' || r.kant === 'ander') auto(ctx, { soort: 'plaats', onderdeel: 'item', onderdeelId: iid, faseId: plaats.faseId, veld: null, kant: r.kant })
      } else {
        const keuze = conflict(ctx, { soort: 'plaats', onderdeel: 'item', onderdeelId: iid, faseId: m.plaats.faseId, veld: null, mijn: m.plaats, ander: a.plaats })
        ;[plaats, reserve] = keuze === 'ander' ? [a.plaats, m.plaats] : [m.plaats, a.plaats]
      }
      // Staat de gekozen doelfase niet meer (de gebruiker koos "Fase verwijderen" bij F3), dan gaat
      // het item naar zijn plaats aan de andere kant. Waarom: het item bestaat aan beide kanten; een
      // keuze over de fase mag een item dat de ander elders hield, niet stil laten verdwijnen.
      const doel = fasenIn.has(plaats.faseId) ? plaats : reserve && fasenIn.has(reserve.faseId) ? reserve : null
      if (doel) geplaatst.set(iid, { item: metOnbekend([['id', iid], ['html', html]], m.item, a.item, ITEM_KEYS), plaats: doel })
      continue
    }

    const kant = m ? 'mijn' : 'ander'
    const eigen = (m ?? a) as { item: Item; plaats: Plaats }
    const faseId = eigen.plaats.faseId
    // Een item in een fase die de andere kant niet heeft (en die het al in de basis had, of nieuw
    // is): het volgt die fase. Zo geeft F3 op de fase één keuze voor de fase met haar items, en geen
    // tweede, tegenstrijdig conflict per item.
    const volgtFase = !tegenover(kant).fasen.has(faseId) && (b === undefined || b.plaats.faseId === faseId)
    // B-68 punt 1 (PO, 2026-12-17): de andere kant mist het item alleen omdat ze de fase verwijderde
    // waar het in de basis stond, en deze kant verplaatste het naar een andere fase. Dan verwijderde
    // niemand het item zelf: het blijft waar deze kant het zette, wat de keuze over die fase ook
    // wordt. Waarom geen eigen F3-vraag: "Fase verwijderen" gaat over de fase, niet over een item dat
    // er niet meer in staat; een tweede vraag zou het item stil kunnen laten verdwijnen.
    const faseWeg = b !== undefined && !tegenover(kant).fasen.has(b.plaats.faseId) && !zelfdePlaats(b.plaats, eigen.plaats)
    if (faseWeg) auto(ctx, { soort: 'plaats', onderdeel: 'item', onderdeelId: iid, faseId, veld: null, kant })
    const blijft =
      volgtFase ||
      faseWeg ||
      bestaat(ctx, {
        onderdeel: 'item',
        onderdeelId: iid,
        faseId,
        kant,
        heeftBasis,
        inBasis: b !== undefined,
        // "Wijzigen = html gewijzigd, ook alleen de opmaak, of verplaatst" (§4.2).
        gewijzigd: () => b !== undefined && (b.item.html !== eigen.item.html || !zelfdePlaats(b.plaats, eigen.plaats)),
        waarde: eigen.item,
      })
    if (blijft && fasenIn.has(faseId)) geplaatst.set(iid, { item: metOnbekend([], eigen.item, null, []), plaats: eigen.plaats })
  }

  /* --- lijsten: volgorde per lijst (V1 tot V3) --- */
  const perLijst = new Map<string, Set<string>>()
  const lijstSleutel = (p: Plaats) => `${p.faseId}\u0000${p.lijst}`
  for (const [iid, g] of geplaatst) {
    const k = lijstSleutel(g.plaats)
    const set = perLijst.get(k) ?? new Set<string>()
    set.add(iid)
    perLijst.set(k, set)
  }
  const fasen = new Map<string, JsonObject>()
  for (const fid of fasenIn) {
    const lijsten = LIJSTEN.map((l): [string, unknown] => {
      const resultaat = perLijst.get(lijstSleutel({ faseId: fid, lijst: l })) ?? new Set<string>()
      const ids = volgorde(ctx, { onderdeel: 'item', faseId: fid, veld: l }, basis ? lijstIds(basis, fid, l) : null, lijstIds(mijn, fid, l), lijstIds(ander, fid, l), resultaat)
      return [l, ids.map((iid) => (geplaatst.get(iid) as { item: JsonObject }).item)]
    })
    const velden = faseVelden.get(fid) as JsonObject
    // Bekende velden in de volgorde van §3.2, onbekende erachter.
    fasen.set(fid, metOnbekend([...FASE_KEYS.filter((k) => !LIJSTEN.includes(k as Lijst)).map((k): [string, unknown] => [k, veld(velden, k)]), ...lijsten], velden, null, FASE_KEYS))
  }

  /* --- volgorde van de fasen --- */
  const faseVolgorde = volgorde(
    ctx,
    { onderdeel: 'fase', faseId: null, veld: null },
    basis ? basis.plan.fasen.map((f) => f.id) : null,
    mijn.plan.fasen.map((f) => f.id),
    ander.plan.fasen.map((f) => f.id),
    fasenIn,
  )

  /* --- contactpersonen: bestaan, velden, faseIds en C3 --- */
  const contactenIn = new Map<string, JsonObject>()
  for (const cid of uniek([...mijn.contacten.keys(), ...ander.contacten.keys()])) {
    const m = mijn.contacten.get(cid)
    const a = ander.contacten.get(cid)
    const b = basis?.contacten.get(cid)
    let faseIds: string[]
    let velden: [string, unknown][]
    if (m && a) {
      velden = ['rol', 'naam', 'telefoon', 'wanneer'].map((k): [string, unknown] => [
        k,
        scalair(ctx, { onderdeel: 'contact', onderdeelId: cid, faseId: null, veld: k }, b ? veld(b, k) : GEEN_BASIS, veld(m, k), veld(a, k)),
      ])
      faseIds = mergeIdSet(b ? b.faseIds : null, m.faseIds, a.faseIds)
      for (const [kant, lijst] of [['mijn', m.faseIds], ['ander', a.faseIds]] as const)
        if (b && canon(lijst) !== canon(b.faseIds)) auto(ctx, { soort: 'faseIds', onderdeel: 'contact', onderdeelId: cid, faseId: null, veld: 'faseIds', kant })
    } else {
      const kant = m ? 'mijn' : 'ander'
      const eigen = (m ?? a) as Contact
      const blijft = bestaat(ctx, {
        onderdeel: 'contact',
        onderdeelId: cid,
        faseId: null,
        kant,
        heeftBasis,
        inBasis: b !== undefined,
        gewijzigd: () => canon(eigen) !== canon(b),
        waarde: eigen,
      })
      if (!blijft) continue
      velden = ['rol', 'naam', 'telefoon', 'wanneer'].map((k): [string, unknown] => [k, veld(eigen, k)])
      faseIds = [...eigen.faseIds]
    }
    // C3: alleen het resultaat van een samenvoeging ruimt verweesde verwijzingen op (§4.2). Een
    // gewoon bewaren doet dat nooit (byte-gelijk terugschrijven, ADR-0003 punt 5).
    const c3 = faseIds.filter((f) => fasenIn.has(f))
    contactenIn.set(cid, metOnbekend([['id', cid], ...velden, ['faseIds', c3]], m ?? a ?? null, m && a ? a : null, CONTACT_KEYS))
  }
  const contactVolgorde = volgorde(
    ctx,
    { onderdeel: 'contact', faseId: null, veld: null },
    basis ? basis.plan.contacten.map((c) => c.id) : null,
    mijn.plan.contacten.map((c) => c.id),
    ander.plan.contacten.map((c) => c.id),
    new Set(contactenIn.keys()),
  )

  /* --- het plan --- */
  const view = weergave(inv)
  const payload = metOnbekend(
    [
      ['kop', kop],
      ['view', view],
      ['fasen', faseVolgorde.map((fid) => fasen.get(fid))],
      ['contacten', contactVolgorde.map((cid) => contactenIn.get(cid))],
    ],
    mijn.plan,
    ander.plan,
    PAYLOAD_KEYS,
  )
  return { payload: payload as SignaleringsplanPayload, conflicten: ctx.conflicten, automatisch: ctx.automatisch }
}

/* ---------- publieke functies ---------- */

/**
 * Elke onverwachte fout (ook een RangeError van een absurd diep genest onbekend veld) wordt
 * `ongeldig`: zo komt er nooit een boodschap met inhoud of een stacktrace met waarden naar buiten.
 */
function zonderInhoudInFout<T>(f: () => T): T {
  try {
    return f()
  } catch (e) {
    if (e instanceof MergeError) throw e
    throw new MergeError('ongeldig')
  }
}

/**
 * Komt een plan boven een aantal-limiet van het schema (§3.3)? Alleen aantallen: elke tekst komt
 * ongewijzigd uit een geldige versie (samenvoegen plakt nooit teksten aan elkaar), en `faseIds`
 * verwijst na C3 alleen naar bestaande fasen, dus haalt de limiet zodra de fasen ze halen.
 * Waarom apart van isValidPayloadV1: zo krijgt de gebruiker "te veel" in plaats van "beschadigd".
 */
function bovenSchemalimiet(p: SignaleringsplanPayload): boolean {
  return (
    p.fasen.length > SCHEMA_LIMITS.fasenMax ||
    p.contacten.length > SCHEMA_LIMITS.contacten ||
    p.fasen.some((f) => LIJSTEN.some((l) => f[l].length > SCHEMA_LIMITS.itemsPerLijst)) ||
    p.contacten.some((c) => c.faseIds.length > SCHEMA_LIMITS.faseIdsPerContact)
  )
}

/** De invoer achter elk resultaat, zodat resolveMerge niet op een nagemaakt of gewijzigd resultaat steunt. */
const invoerVan = new WeakMap<MergeResult, Invoer>()

/** Wat het voorstel toont bij een conflict zonder keuze: de eigen versie, en een onderdeel behouden. */
const voorlopig = (c: PlanConflict): Keuze => c.voorselectie ?? (c.soort === 'bestaan' || c.soort === 'geenBasis' ? 'behouden' : 'mijn')

/**
 * Voegt `mijn` en `ander` samen tegen `basis` (§4.2). Geeft een voorstel, de conflicten en het
 * overzicht van wat automatisch ging. Doet geen netwerk, bewaart niets en logt niets.
 * `history`, `comments` en `lock` horen niet bij de payload: zie mergePlanMeta en #23.
 */
export function mergePlan(input: MergeInput): MergeResult {
  return zonderInhoudInFout(() => {
    const inv = leesInvoer(input)
    const r = bouw(inv, voorlopig)
    const result: MergeResult = Object.freeze({
      voorstel: kloon(r.payload),
      conflicten: Object.freeze(r.conflicten.map((c) => Object.freeze(c))),
      automatisch: Object.freeze(r.automatisch.map((a) => Object.freeze(a))),
      bovenLimiet: bovenSchemalimiet(r.payload),
    })
    invoerVan.set(result, inv)
    return result
  })
}

const pastBij = (c: PlanConflict, k: unknown): k is Keuze =>
  c.soort === 'bestaan' || c.soort === 'geenBasis' ? k === 'behouden' || k === 'weglaten' : k === 'mijn' || k === 'ander'

/**
 * Het samengevoegde plan met de keuzes van de gebruiker (per conflict-id).
 * - Weigert (`open-conflict`) zolang een conflict zonder voorselectie geen keuze heeft: een fase,
 *   item of contactpersoon wordt nooit automatisch beslist (§4.3 punt 3). Een kopconflict zonder
 *   keuze gebruikt de voorselectie "mijn".
 * - Past C3 toe, saneert opnieuw en controleert het schema en de unieke id's: liever een fout dan
 *   een plan dat we zelf niet meer openen.
 */
export function resolveMerge(result: MergeResult, keuzes: ReadonlyMap<string, Keuze>): SignaleringsplanPayload {
  return zonderInhoudInFout(() => {
    const inv = invoerVan.get(result)
    if (inv === undefined) throw new MergeError('ongeldig')
    const r = bouw(inv, (c) => {
      const k: unknown = keuzes.get(c.id)
      if (k === undefined) {
        if (c.voorselectie !== null) return c.voorselectie
        throw new MergeError('open-conflict')
      }
      if (!pastBij(c, k)) throw new MergeError('ongeldige-keuze')
      return k
    })
    // Verdediging in de diepte: B-68 punt 2 maakt van "aan beide kanten F2" een conflict, maar
    // keuzes als "Fase verwijderen" of "Weglaten" voor elke overgebleven fase kunnen nog alles weghalen.
    if (r.payload.fasen.length === 0) throw new MergeError('geen-fasen')
    if (bovenSchemalimiet(r.payload)) throw new MergeError('boven-limiet')
    const plan = sanitizeItems(r.payload)
    if (!isValidPayloadV1(plan) || !hasUniqueIds(plan)) throw new MergeError('ongeldig')
    return kloon(plan)
  })
}

/* ---------- opmerkingen en geschiedenis ---------- */

const listOf = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

/**
 * `history` en `comments` van twee versies van hetzelfde bestand samenvoegen met mergeCollaboration
 * (§4.2); de rest van de envelop komt van `ours`. Naar het voorbeeld van mergeDocumentMeta in
 * Gezinsplan. Opmerkingen waarvan het onderdeel na samenvoegen weg is: orphanComments met planNodeIds.
 */
export function mergePlanMeta(ours: PlanMeta, theirs: PlanMeta): PlanMeta {
  const merged = mergeCollaboration(
    { history: listOf<HistoryEntry>(ours.envelope.history), comments: listOf<Comment>(ours.envelope.comments) },
    { history: listOf<HistoryEntry>(theirs.envelope.history), comments: listOf<Comment>(theirs.envelope.comments) },
  )
  return { ...ours, envelope: { ...ours.envelope, history: merged.history, comments: merged.comments } }
}

/** De id's waar een opmerking aan kan hangen (`nodeId`, §5.1): kop, fasen, items en contactpersonen. */
export function planNodeIds(plan: SignaleringsplanPayload): Set<string> {
  return new Set([plan.kop.id, ...plan.fasen.flatMap((f) => [f.id, ...LIJSTEN.flatMap((l) => f[l].map((i) => i.id))]), ...plan.contacten.map((c) => c.id)])
}
