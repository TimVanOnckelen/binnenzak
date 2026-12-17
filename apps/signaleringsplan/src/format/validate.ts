/*
 * Runtime-validatie van de payload van Signaleringsplan, `schemaVersion` 1 (spec
 * signaleringsplan.md §3.3). Een handgeschreven spiegel van
 * packages/core/schema/signaleringsplan/payload.v1.schema.json.
 *
 * Waarom geen Ajv in de app: Ajv compileert met `new Function`, en de CSP laat geen `unsafe-eval`
 * toe (bestandsformaat.md §8.2). validate.test.ts bewijst dat deze functie en Ajv het over elke
 * fixture en over een reeks gemuteerde payloads eens zijn.
 *
 * Regels voor deze spiegel, zodat ze exact het schema blijft:
 * - Een veld telt alleen als eigen sleutel (`hasOwn`). JSON.parse maakt van `__proto__` een gewone
 *   eigen sleutel; een geërfde waarde mag nooit als veld van het bestand tellen.
 * - Optionele velden worden alleen gecontroleerd als ze er zijn, zoals `properties`.
 * - Lengtes in codepunten op de ruwe string, zoals `maxLength`. Geen NFC: Ajv normaliseert niet,
 *   en twee oordelen over hetzelfde bestand zouden §11.2 punt 1 breken. NFC hoort bij de editor.
 * - Patronen met de vlag `u`, zoals Ajv ze test.
 * - Onbekende velden zijn altijd toegelaten (geen `additionalProperties: false`, ADR-0003 punt 5).
 *
 * Wat JSON Schema niet kan uitdrukken, staat apart: hasUniqueIds. Die controle hoort bij de lezer
 * (spec §4.1: een dubbele id is `ongeldig`), niet bij deze spiegel.
 */
import { codePoints, hasOwn, isObject, isUuid, type JsonObject } from '@binnenzak/core'
import { LIJSTEN, SCHEMA_LIMITS as L, TONEN, VIEWS } from './types'

/*
 * Besturingstekens in een tekenklasse zijn hier net de bedoeling: ze worden geweigerd (spec §3.3).
 * Daarom staat no-control-regex voor deze twee patronen uit.
 */
/** Eén regel: geen besturingstekens U+0000–U+001F en U+007F (spec §3.3). */
// eslint-disable-next-line no-control-regex
const REGEL = /^[^\u0000-\u001F\u007F]*$/u
/** Zoals REGEL, maar `\n` (U+000A) mag: `omschrijving` en `wanneer`. */
// eslint-disable-next-line no-control-regex
const TEKST = /^[^\u0000-\u0009\u000B-\u001F\u007F]*$/u
/** Alleen cijfers, spatie en `+ ( ) . / -`. Geen letters, dus geen `javascript:` of `tel:`. */
export const TELEFOON_PATTERN = /^[+0-9 ()./-]*$/u
/**
 * Eén ingebedde png, jpeg of webp (ADR-0003 punt 6). Geen URL, geen SVG, geen gif: zo kan een foto
 * nooit iets ophalen of script dragen (ADR-0001). Lineair, zonder geneste herhaling, zodat een foto
 * van enkele MB de tab niet laat vastlopen (ReDoS), zoals BASE64_PATTERN in core.
 */
export const FOTO_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]*={0,2}$/u
/**
 * Een bestaande gregoriaanse kalenderdatum JJJJ-MM-DD, schrikkeljaren inbegrepen. Letterlijk
 * hetzelfde patroon als `$defs.datum` in het schema (risico 2 van het bouwplan, optie a): zo geeft
 * een gewone JSON-Schema-validator bij een organisatie hetzelfde oordeel als de app (B-21), zonder
 * `format: date` en dus zonder ajv-formats. Lineair: alleen alternatieven van vaste lengte.
 */
export const KALENDERDATUM_PATTERN =
  /^(?:[0-9]{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12][0-9]|3[01])|(?:0[469]|11)-(?:0[1-9]|[12][0-9]|30)|02-(?:0[1-9]|1[0-9]|2[0-8]))|(?:[0-9]{2}(?:0[48]|[2468][048]|[13579][26])|(?:[02468][048]|[13579][26])00)-02-29)$/u

const isStr = (v: unknown): v is string => typeof v === 'string'
const opt = (o: JsonObject, k: string, check: (v: unknown) => boolean) => !hasOwn(o, k) || check(o[k])
const req = (o: JsonObject, keys: readonly string[]) => keys.every((k) => hasOwn(o, k))
const regel = (max: number) => (v: unknown) => isStr(v) && REGEL.test(v) && codePoints(v) <= max
const tekst = (max: number) => (v: unknown) => isStr(v) && TEKST.test(v) && codePoints(v) <= max
const arrayOf = (check: (v: unknown) => boolean, max: number, min = 0) => (v: unknown) =>
  Array.isArray(v) && v.length >= min && v.length <= max && v.every(check)
const oneOf = (values: readonly string[]) => (v: unknown) => isStr(v) && values.includes(v)

/** true voor een string die een bestaande kalenderdatum is (spec §3.3 `kop.opgesteldOp`). */
export const isCalendarDate = (s: unknown): s is string => isStr(s) && KALENDERDATUM_PATTERN.test(s)
const isNullableDate = (v: unknown) => v === null || isCalendarDate(v)
const isFoto = (v: unknown) => v === null || (isStr(v) && FOTO_PATTERN.test(v))

/** Exact `bord` of `leesversie` (`enum`, hoofdlettergevoelig). */
export const isView = oneOf(VIEWS)
export const isToon = oneOf(TONEN)

const isKop = (v: unknown) =>
  isObject(v) &&
  req(v, ['id', 'voornaam']) &&
  isUuid(v.id) &&
  regel(L.voornaam)(v.voornaam) &&
  opt(v, 'achternaam', regel(L.achternaam)) &&
  opt(v, 'foto', isFoto) &&
  opt(v, 'opgesteldOp', isNullableDate) &&
  opt(v, 'evaluatieOp', isNullableDate) &&
  opt(v, 'opgesteldDoor', regel(L.opgesteldDoor))

const isItem = (v: unknown) => isObject(v) && req(v, ['id', 'html']) && isUuid(v.id) && regel(L.itemHtml)(v.html)
const isLijst = arrayOf(isItem, L.itemsPerLijst)

const isFase = (v: unknown) =>
  isObject(v) &&
  req(v, ['id', 'naam', 'toon', ...LIJSTEN]) &&
  isUuid(v.id) &&
  regel(L.faseNaam)(v.naam) &&
  isToon(v.toon) &&
  opt(v, 'omschrijving', tekst(L.omschrijving)) &&
  LIJSTEN.every((k) => isLijst(v[k]))

/** `uniqueItems` op een lijst van strings: dezelfde uitkomst als de diepe vergelijking van Ajv. */
const uniqueStrings = (v: unknown[]) => new Set(v).size === v.length

const isContact = (v: unknown) =>
  isObject(v) &&
  req(v, ['id', 'rol', 'faseIds']) &&
  isUuid(v.id) &&
  regel(L.rol)(v.rol) &&
  opt(v, 'naam', regel(L.naam)) &&
  opt(v, 'telefoon', (x) => isStr(x) && codePoints(x) <= L.telefoon && TELEFOON_PATTERN.test(x)) &&
  opt(v, 'wanneer', tekst(L.wanneer)) &&
  arrayOf(isUuid, L.faseIdsPerContact)(v.faseIds) &&
  uniqueStrings(v.faseIds as unknown[])

/** Valideert een payload zoals payload.v1.schema.json. Dubbele id's: zie hasUniqueIds. */
export const isValidPayloadV1 = (p: unknown): boolean =>
  isObject(p) &&
  req(p, ['kop', 'fasen', 'contacten']) &&
  isKop(p.kop) &&
  opt(p, 'view', isView) &&
  arrayOf(isFase, L.fasenMax, L.fasenMin)(p.fasen) &&
  arrayOf(isContact, L.contacten)(p.contacten)

/**
 * Elke id van `kop`, een fase, een item of een contactpersoon komt maar één keer voor in het hele
 * bestand (spec §3.3, §4.1). `faseIds` zijn verwijzingen en tellen niet mee. Alleen op een payload
 * die isValidPayloadV1 al haalde.
 *
 * Waarom weigeren en niet herstellen (anders dan Gezinsplan): samenvoegen (#176) en opmerkingen
 * (`nodeId`) steunen op een id per onderdeel. Een nieuwe id uitdelen zou een opmerking of een
 * samenvoeging stil aan het verkeerde onderdeel hangen.
 */
export function hasUniqueIds(p: unknown): boolean {
  if (!isValidPayloadV1(p)) return false
  const payload = p as JsonObject & { kop: JsonObject; fasen: JsonObject[]; contacten: JsonObject[] }
  const seen = new Set<unknown>()
  const add = (id: unknown) => {
    if (seen.has(id)) return false
    seen.add(id)
    return true
  }
  if (!add(payload.kop.id)) return false
  for (const fase of payload.fasen) {
    if (!add(fase.id)) return false
    for (const lijst of LIJSTEN) for (const item of fase[lijst] as JsonObject[]) if (!add(item.id)) return false
  }
  return payload.contacten.every((c) => add(c.id))
}
