/*
 * Diagnoserapport zonder inhoud (#30, B-16, ADR-0001).
 *
 * Het rapport helpt bij support en gaat alleen naar het klembord, nooit naar een server. Het
 * bevat uitsluitend technische velden met een vaste vorm: de appversie, de build-hash, een grove
 * browser en OS, de connector, de licentiestate, de toestelmodus, de laatste 20 foutcodes en wat
 * de browser ondersteunt. Nooit titels, namen, bestandsnamen, e-mailadressen of foutteksten:
 * een fout wordt vervangen door een code, en een code die niet op een code lijkt door `onbekend`.
 */

declare const __BINNENZAK_VERSION__: string | undefined
declare const __BINNENZAK_BUILD__: string | undefined

export const MAX_ERROR_CODES = 20
export const MAX_REPORT_BYTES = 2048

export interface ErrorEntry {
  code: string
  /** ISO 8601 in UTC, zonder milliseconden. */
  at: string
}

const SAFE_CODE = /^[A-Za-z][A-Za-z0-9-]{0,63}$/

/** Een foutcode die er als een code uitziet; alles anders (vrije tekst, namen) wordt `onbekend`. */
export const safeCode = (code: unknown): string => (typeof code === 'string' && SAFE_CODE.test(code) ? code : 'onbekend')

const errors: ErrorEntry[] = []

/** Onthoudt een foutcode (alleen in het geheugen van dit tabblad) voor het diagnoserapport. */
export function recordErrorCode(code: unknown, now: Date = new Date()): void {
  errors.push({ code: safeCode(code), at: now.toISOString().slice(0, 19) + 'Z' })
  if (errors.length > MAX_ERROR_CODES) errors.splice(0, errors.length - MAX_ERROR_CODES)
}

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

export interface DiagnoseInput {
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
  now?: Date
}

const yn = (v: boolean | null) => (v === null ? 'onbekend' : v ? 'ja' : 'nee')

/** Het rapport als gewone tekst, compact en leesbaar. Past altijd binnen MAX_REPORT_BYTES. */
export function buildDiagnose(i: DiagnoseInput): string {
  const { browser, os } = describeBrowser(i.userAgent)
  const lic =
    i.license.kind === 'gratis'
      ? 'gratis'
      : `organisatie, ${safeCode(i.license.state)}${i.license.reason ? ` (${safeCode(i.license.reason)})` : ''}`
  const errs = i.errors.slice(-MAX_ERROR_CODES)
  const lines = [
    'Gezinsplan diagnose (zonder inhoud)',
    `Gemaakt: ${(i.now ?? new Date()).toISOString().slice(0, 19)}Z`,
    `App: ${i.version.replace(/[^0-9A-Za-z.+-]/g, '?').slice(0, 32)}, build ${i.build.replace(/[^0-9a-f]/gi, '').slice(0, 40) || 'onbekend'}`,
    `Browser: ${browser}`,
    `Besturingssysteem: ${os}`,
    `Connector: ${i.connector}`,
    `Licentie: ${lic}`,
    `Toestelmodus: ${i.deviceMode}`,
    `Passkey-PRF: ${yn(i.prf)}`,
    `File System Access: ${yn(i.fileSystemAccess)}`,
    `Laatste fouten (${errs.length}):`,
    ...(errs.length ? errs.map((e) => `  ${e.at} ${safeCode(e.code)}`) : ['  geen']),
  ]
  return lines.join('\n')
}

/** De versie en build-hash van deze build (Vite `define`), of `onbekend` zonder. */
export const appVersion = () => (typeof __BINNENZAK_VERSION__ === 'string' ? __BINNENZAK_VERSION__ : 'onbekend')
export const appBuild = () => (typeof __BINNENZAK_BUILD__ === 'string' ? __BINNENZAK_BUILD__ : 'onbekend')
