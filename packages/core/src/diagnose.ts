/*
 * Diagnoserapport zonder inhoud (#30, #174, B-16, ADR-0001). Verhuisd uit Gezinsplan.
 *
 * Het rapport helpt bij support en gaat alleen naar het klembord, nooit naar een server. Het
 * bevat uitsluitend technische velden met een vaste vorm: de appversie, de build-hash, een grove
 * browser en OS, de connector, de licentiestate, de toestelmodus, de laatste 20 foutcodes en wat
 * de browser ondersteunt. Nooit titels, namen, bestandsnamen, e-mailadressen of foutteksten:
 * een fout wordt vervangen door een code, en een code die niet in de allowlist staat door `onbekend`.
 */

import { CRYPTO_ERROR_CODES, isCryptoError } from './crypto/errors'
import { isFormatError, type FormatErrorCode } from './envelope'

export const MAX_ERROR_CODES = 20
export const MAX_REPORT_BYTES = 2048

export interface ErrorEntry {
  code: string
  /** ISO 8601 in UTC, zonder milliseconden. */
  at: string
}

/**
 * De enige foutcodes die in het rapport mogen komen (vaste allowlist). Alles daarbuiten, dus ook
 * vrije tekst, veldnamen en waarden, wordt `onbekend`.
 */
const FORMAT_CODES: Record<FormatErrorCode, true> = {
  'te-groot': true,
  'geen-json': true,
  'geen-envelop': true,
  'nieuwere-envelop': true,
  'andere-app': true,
  versleuteld: true,
  ongeldig: true,
  'nieuwere-payload': true,
}
const OTHER_CODES = [
  // Word-import en -export van Signaleringsplan (spec signaleringsplan.md §8 en §9, #192, #193).
  // Waarom nu al: het rapport moet elke code van §9 kennen zodra de app ze logt; een code die
  // ontbreekt, wordt stil `onbekend` en helpt support dan niet. Het zijn vaste termen, geen inhoud.
  'docx-te-groot',
  'docx-ongeldig',
  'docx-leeg',
  // Eigen codes van de app.
  'klembord-mislukt',
  'onbekend',
  // Namen van opslagfouten (IndexedDB, localStorage, File System Access) en connectorfouten.
  'QuotaExceededError',
  'SecurityError',
  'InvalidStateError',
  'NotFoundError',
  'NotAllowedError',
  'NotSupportedError',
  'AbortError',
  'DataError',
  'DataCloneError',
  'ConstraintError',
  'TransactionInactiveError',
  'ReadOnlyError',
  'VersionError',
  'UnknownError',
  'ConflictError',
  'PermissionError',
  'TypeError',
  'RangeError',
  'Error',
]
export const KNOWN_ERROR_CODES: ReadonlySet<string> = new Set<string>([
  ...CRYPTO_ERROR_CODES,
  ...Object.keys(FORMAT_CODES),
  ...OTHER_CODES,
])

/** Vaste licentietermen (packages/license: LicenseState en LicenseReason). */
const LICENSE_TERMS: ReadonlySet<string> = new Set(['active', 'grace', 'readonly', 'geen-token', 'app-niet-in-licentie', 'verlopen'])
const licenseTerm = (v: unknown): string => (typeof v === 'string' && LICENSE_TERMS.has(v) ? v : 'onbekend')

/** Een bekende foutcode uit de allowlist; alles anders (vrije tekst, namen, veldnamen) wordt `onbekend`. */
export const safeCode = (code: unknown): string => (typeof code === 'string' && KNOWN_ERROR_CODES.has(code) ? code : 'onbekend')

const errors: ErrorEntry[] = []

/** Onthoudt een foutcode (alleen in het geheugen van dit tabblad) voor het diagnoserapport. */
export function recordErrorCode(code: unknown, now: Date = new Date()): void {
  errors.push({ code: safeCode(code), at: now.toISOString().slice(0, 19) + 'Z' })
  if (errors.length > MAX_ERROR_CODES) errors.splice(0, errors.length - MAX_ERROR_CODES)
}

/** Naam van een fout, zonder boodschap of stack: DOMException is niet overal een Error-subklasse. */
export const errorName = (error: unknown): string => {
  if (isFormatError(error) || isCryptoError(error)) return error.code
  const name = (error as { name?: unknown } | null)?.name
  // Zelfde letters-allowlist als toConnectorError: een eigen `name` kan in theorie inhoud bevatten (ADR-0001).
  // Voor het rapport filtert `safeCode` daarna nog eens op de vaste lijst.
  return typeof name === 'string' && /^[A-Za-z]{1,64}$/.test(name) ? name : 'onbekende fout'
}

/**
 * Dé plek waar de app een fout logt: onthoudt de code voor het diagnoserapport en schrijft alleen
 * context en code naar de console, nooit de message, de stack of het Error-object (ADR-0001, B-16).
 * Geeft de code terug. `context` is een vaste tekst van de aanroeper, nooit data.
 */
export function logErrorCode(context: string, code: unknown): string {
  const safe = safeCode(code)
  recordErrorCode(safe)
  console.error(`${context}:`, safe)
  return safe
}

/** Logt een fout als code, zie `logErrorCode`. */
export const logError = (context: string, error: unknown): string => logErrorCode(context, errorName(error))

export const recentErrors = (): ErrorEntry[] => errors.slice()
/** Voor tests. */
export const clearRecordedErrors = () => {
  errors.length = 0
}

/** De browser en het OS, grof (naam en hoofdversie): niet de volledige user-agent. */
export function describeBrowser(ua: string): { browser: string; os: string } {
  const pick = (list: [RegExp, string][]) => {
    for (const [re, name] of list) {
      const m = re.exec(ua)
      if (m) return m[1] ? `${name} ${m[1]}` : name
    }
    return 'onbekend'
  }
  const browser = pick([
    [/Edg\/(\d+)/, 'Edge'],
    [/OPR\/(\d+)/, 'Opera'],
    [/Firefox\/(\d+)/, 'Firefox'],
    [/Chrome\/(\d+)/, 'Chrome'],
    [/Version\/(\d+).*Safari/, 'Safari'],
  ])
  const os = pick([
    [/Windows/, 'Windows'],
    [/Android/, 'Android'],
    [/iPhone|iPad/, 'iOS'],
    [/Mac OS X/, 'macOS'],
    [/CrOS/, 'ChromeOS'],
    [/Linux/, 'Linux'],
  ])
  return { browser, os }
}

/**
 * De enige extra velden die een app aan het rapport mag toevoegen, elk met een vaste lijst waarden.
 * Wat niet in deze lijst staat, of een waarde buiten de lijst, komt niet in het rapport (`onbekend`
 * voor de waarde). Zo kan een app er nooit inhoud, namen of vrije tekst in krijgen (ADR-0001, B-16).
 */
export const DIAGNOSE_EXTRA_FIELDS = {
  thema: { label: 'Thema', values: ['licht', 'donker', 'systeem'] },
  taal: { label: 'Taal', values: ['nl-BE', 'nl', 'fr', 'de', 'en'] },
  schermgrootte: { label: 'Schermgrootte', values: ['smal', 'middel', 'breed'] },
  aanraken: { label: 'Aanraken', values: ['ja', 'nee'] },
} as const satisfies Record<string, { label: string; values: readonly string[] }>

export type DiagnoseExtraField = keyof typeof DIAGNOSE_EXTRA_FIELDS
export type DiagnoseExtra = { [K in DiagnoseExtraField]?: (typeof DIAGNOSE_EXTRA_FIELDS)[K]['values'][number] }

export interface DiagnoseInput {
  /** Naam van de app in de kop, uit DIAGNOSE_APP_NAMES; een andere naam wordt `binnenzak`. */
  appName: DiagnoseAppName
  version: string
  build: string
  userAgent: string
  /** Waar het plan bewaard wordt, als vaste term. */
  connector: 'indexeddb' | 'indexeddb+bestand' | 'geheugen'
  license: { kind: 'gratis' } | { kind: 'organisatie'; state: string; reason?: string }
  deviceMode: 'personal' | 'shared'
  prf: boolean | null
  fileSystemAccess: boolean
  errors: ErrorEntry[]
  /** Optionele extra velden, alleen uit DIAGNOSE_EXTRA_FIELDS. Al het andere wordt genegeerd. */
  extra?: DiagnoseExtra
  now?: Date
}

const yn = (v: boolean | null) => (v === null ? 'onbekend' : v ? 'ja' : 'nee')

/*
 * Waarom elk veld hieronder opnieuw gecontroleerd wordt, ook al legt het type het al vast: het
 * pakket wordt door andere apps gebruikt, en een cast of een JS-aanroeper omzeilt het type. Het
 * rapport mag nooit inhoud bevatten "ook niet als een app dat probeert" (#174, B-16, ADR-0001).
 * Daarom komt elk veld uit een vaste lijst of door een strikte vorm-regex, en anders `onbekend`.
 */

/**
 * De namen van de binnenzak-apps die in de kop mogen staan. Een vaste lijst, geen tekenfilter:
 * een filter op letters en spaties laat ook een volledige naam ("Jarne Peeters") door.
 */
export const DIAGNOSE_APP_NAMES = ['Gezinsplan', 'Signaleringsplan', 'binnenzak'] as const
export type DiagnoseAppName = (typeof DIAGNOSE_APP_NAMES)[number]
const APP_NAMES: ReadonlySet<string> = new Set(DIAGNOSE_APP_NAMES)
const CONNECTORS: ReadonlySet<string> = new Set(['indexeddb', 'indexeddb+bestand', 'geheugen'])
const DEVICE_MODES: ReadonlySet<string> = new Set(['personal', 'shared'])
const oneOf = (set: ReadonlySet<string>, v: unknown, fallback = 'onbekend'): string =>
  typeof v === 'string' && set.has(v) ? v : fallback
/** Strikt ISO 8601 in UTC zonder milliseconden, de vorm die recordErrorCode schrijft; al het andere wordt `onbekend`. */
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
const safeAt = (v: unknown): string => (typeof v === 'string' && ISO_UTC.test(v) ? v : 'onbekend')
/**
 * Een semver-versie (package.json), met hoogstens een vaste pre-release-term. Geen tekenfilter: een
 * filter op letters en cijfers laat ook een naam door.
 */
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-(alpha|beta|rc)(\.\d{1,4})?)?$/
const safeVersion = (v: unknown): string => (typeof v === 'string' && VERSION.test(v) ? v : 'onbekend')
/** Een git-hash: alleen hexadecimale tekens, dus nooit een naam. */
const safeBuild = (v: unknown): string => (typeof v === 'string' && /^[0-9a-f]{7,40}$/i.test(v) ? v : 'onbekend')
const LICENSE_KINDS: ReadonlySet<string> = new Set(['gratis', 'organisatie'])
const safeBool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)

/** Het rapport als gewone tekst, compact en leesbaar. Past altijd binnen MAX_REPORT_BYTES. */
export function buildDiagnose(i: DiagnoseInput): string {
  const { browser, os } = describeBrowser(typeof i.userAgent === 'string' ? i.userAgent : '')
  const license = (i.license ?? {}) as { kind?: unknown; state?: unknown; reason?: unknown }
  const kind = oneOf(LICENSE_KINDS, license.kind)
  const lic =
    kind === 'organisatie'
      ? `organisatie, ${licenseTerm(license.state)}${license.reason ? ` (${licenseTerm(license.reason)})` : ''}`
      : kind
  const errs = (Array.isArray(i.errors) ? i.errors : []).slice(-MAX_ERROR_CODES)
  const extra = (Object.keys(DIAGNOSE_EXTRA_FIELDS) as DiagnoseExtraField[]).flatMap((k) => {
    const given = (i.extra as Record<string, unknown> | undefined)?.[k]
    if (given === undefined) return []
    const { label, values } = DIAGNOSE_EXTRA_FIELDS[k]
    return [`${label}: ${typeof given === 'string' && (values as readonly string[]).includes(given) ? given : 'onbekend'}`]
  })
  const lines = [
    `${oneOf(APP_NAMES, i.appName, 'binnenzak')} diagnose (zonder inhoud)`,
    `Gemaakt: ${(i.now instanceof Date && !isNaN(i.now.getTime()) ? i.now : new Date()).toISOString().slice(0, 19)}Z`,
    `App: ${safeVersion(i.version)}, build ${safeBuild(i.build)}`,
    `Browser: ${browser}`,
    `Besturingssysteem: ${os}`,
    `Connector: ${oneOf(CONNECTORS, i.connector)}`,
    `Licentie: ${lic}`,
    `Toestelmodus: ${oneOf(DEVICE_MODES, i.deviceMode)}`,
    `Passkey-PRF: ${yn(safeBool(i.prf))}`,
    `File System Access: ${yn(safeBool(i.fileSystemAccess))}`,
    ...extra,
    `Laatste fouten (${errs.length}):`,
    ...(errs.length ? errs.map((e) => `  ${safeAt(e?.at)} ${safeCode(e?.code)}`) : ['  geen']),
  ]
  return lines.join('\n')
}
