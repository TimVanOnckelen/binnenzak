/*
 * Toestelmodus (#13, ADR-0007, B-01): `personal` of `shared`, opgelegd door de organisatie.
 *
 * Puur: geen DOM, geen opslag, geen netwerk. De app leest de config bij de build (Vite `define`,
 * zie apps/gezinsplan/vite.config.ts) en later de claim `deviceMode` uit de licentietoken
 * (#18-20). Waarom bij de build en niet met een runtime-`fetch('/config.json')`: dat vraagt
 * `connect-src 'self'`, wat ADR-0002 en architectuur §8.1 bewust uitsluiten.
 */

export type DeviceMode = 'personal' | 'shared'
export type DevicePolicySource = 'default' | 'organisatie-config' | 'licentie'

export interface DevicePolicy {
  mode: DeviceMode
  /** Na zoveel ms zonder activiteit wist de app alles. Geldt alleen bij `shared`. */
  idleTimeoutMs: number
  source: DevicePolicySource
}

export const DEFAULT_IDLE_TIMEOUT_MINUTES = 15
export const MIN_IDLE_TIMEOUT_MINUTES = 1
export const MAX_IDLE_TIMEOUT_MINUTES = 120
const MINUTE = 60_000

export const DEFAULT_DEVICE_POLICY: Readonly<DevicePolicy> = Object.freeze({
  mode: 'personal',
  idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MINUTES * MINUTE,
  source: 'default',
})

export type DeviceConfigErrorCode =
  | 'geen-object'
  | 'onbekend-veld'
  | 'ontbrekende-modus'
  | 'ongeldige-modus'
  | 'ongeldige-timeout'
  | 'ongeldig-commentaar'

const MESSAGES: Record<DeviceConfigErrorCode, string> = {
  'geen-object': 'config.json moet een JSON-object zijn.',
  'onbekend-veld': 'config.json bevat een onbekend veld. Toegelaten: deviceMode, idleTimeoutMinutes, $comment.',
  'ontbrekende-modus': 'config.json mist het verplichte veld deviceMode ("personal" of "shared").',
  'ongeldige-modus': 'deviceMode in config.json moet exact "personal" of "shared" zijn.',
  'ongeldige-timeout': `idleTimeoutMinutes in config.json moet een geheel getal van ${MIN_IDLE_TIMEOUT_MINUTES} tot ${MAX_IDLE_TIMEOUT_MINUTES} zijn.`,
  'ongeldig-commentaar': '$comment in config.json moet tekst zijn.',
}

// Waarom een allowlist op de veldnaam: een tikfout als `devicemode` noemen helpt IT, maar een
// willekeurige sleutel kan in theorie gevoelige tekst bevatten, en de boodschap komt in een
// build-log terecht. Waarden uit de config staan nooit in de boodschap.
const SAFE_FIELD = /^[A-Za-z$_][A-Za-z0-9_]{0,63}$/

export class DeviceConfigError extends Error {
  readonly code: DeviceConfigErrorCode
  constructor(code: DeviceConfigErrorCode, field?: string) {
    const extra = field && SAFE_FIELD.test(field) ? ` (veld: ${field})` : ''
    super(MESSAGES[code] + extra)
    this.name = 'DeviceConfigError'
    this.code = code
  }
}

const ALLOWED_FIELDS = new Set(['deviceMode', 'idleTimeoutMinutes', '$comment'])

const isMode = (v: unknown): v is DeviceMode => v === 'personal' || v === 'shared'

/**
 * Leest de `config.json` van een organisatie. `undefined` betekent: geen config, dus de standaard
 * (`personal`). Gooit `DeviceConfigError` bij alles wat niet exact klopt.
 *
 * Waarom zo streng (een onbekend veld is een fout): een tikfout mag nooit stil `personal`
 * worden, want dan blijft er op een gedeelde pc inhoud staan terwijl IT denkt dat dat niet zo is.
 */
export function parseDeviceConfig(json: unknown): DevicePolicy {
  if (json === undefined) return { ...DEFAULT_DEVICE_POLICY }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new DeviceConfigError('geen-object')
  // Object.keys geeft ook een eigen `__proto__` uit JSON.parse terug, zodat dat als onbekend veld faalt.
  for (const key of Object.keys(json)) {
    if (!ALLOWED_FIELDS.has(key)) throw new DeviceConfigError('onbekend-veld', key)
  }
  const obj = json as Record<string, unknown>
  const has = (k: string) => Object.prototype.hasOwnProperty.call(obj, k)
  if (has('$comment') && typeof obj.$comment !== 'string') throw new DeviceConfigError('ongeldig-commentaar')
  if (!has('deviceMode')) throw new DeviceConfigError('ontbrekende-modus')
  if (!isMode(obj.deviceMode)) throw new DeviceConfigError('ongeldige-modus')
  let minutes = DEFAULT_IDLE_TIMEOUT_MINUTES
  if (has('idleTimeoutMinutes')) {
    const m = obj.idleTimeoutMinutes
    if (typeof m !== 'number' || !Number.isInteger(m) || m < MIN_IDLE_TIMEOUT_MINUTES || m > MAX_IDLE_TIMEOUT_MINUTES) {
      throw new DeviceConfigError('ongeldige-timeout')
    }
    minutes = m
  }
  return { mode: obj.deviceMode, idleTimeoutMs: minutes * MINUTE, source: 'organisatie-config' }
}

/** Een policy die van buiten komt, opnieuw controleren: ze kan door een bug of manipulatie kapot zijn. */
function isValidPolicy(p: DevicePolicy): boolean {
  return (
    isMode(p.mode) &&
    Number.isInteger(p.idleTimeoutMs) &&
    p.idleTimeoutMs >= MIN_IDLE_TIMEOUT_MINUTES * MINUTE &&
    p.idleTimeoutMs <= MAX_IDLE_TIMEOUT_MINUTES * MINUTE
  )
}

/**
 * Combineert de bronnen. Regel: zegt één bron `shared`, dan is het `shared`. Een gebruiker kan
 * de modus nooit wijzigen: er is geen bron "gebruiker".
 *
 * Waarom fail closed bij een onbekende waarde: wie iets anders dan `personal` doorgeeft, wil
 * duidelijk iets opleggen. Bij twijfel kiezen we de modus die niets op het toestel laat staan
 * (ADR-0007). De prijs: bestaande lokale plannen worden bij de start gewist (zie restrisico's).
 */
export function resolveDevicePolicy(sources: {
  build?: DevicePolicy
  token?: { deviceMode?: DeviceMode }
}): DevicePolicy {
  let base: DevicePolicy = { ...DEFAULT_DEVICE_POLICY }
  if (sources.build) {
    base = isValidPolicy(sources.build)
      ? { ...sources.build }
      : { mode: 'shared', idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MINUTES * MINUTE, source: 'organisatie-config' }
  }
  const claim = sources.token?.deviceMode
  if (claim === undefined || claim === 'personal' || base.mode === 'shared') return base
  // claim is 'shared' of een onbekende waarde: shared, met de standaardtimeout (de build had personal).
  return { mode: 'shared', idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MINUTES * MINUTE, source: 'licentie' }
}

/**
 * De policy met de modus uit een geverifieerde licentietoken erbij (#19, licentietoken §9). Via
 * resolveDevicePolicy, zodat een token de modus alleen strenger kan maken, nooit losser.
 * Hier in core (#107) en niet in een app: de shell en Gezinsplan moeten exact dezelfde regel
 * volgen, anders kan het ene pad `personal` blijven waar het andere al wist (ADR-0007).
 */
export function policyWithLicense(policy: DevicePolicy, tokenMode: DeviceMode | null): DevicePolicy {
  return resolveDevicePolicy({ build: policy, token: tokenMode === null ? undefined : { deviceMode: tokenMode } })
}

/**
 * Moet deze pagina nu naar `shared` en dus meteen wissen? Alleen als ze nog `personal` is en de
 * token `shared` oplegt (ADR-0007). Is ze al `shared`, dan wiste de start al; opnieuw wissen zou
 * ook de lopende sessie (in het geheugen) treffen.
 */
export const needsSharedEscalation = (policy: DevicePolicy, tokenMode: DeviceMode | null) =>
  policy.mode !== 'shared' && policyWithLicense(policy, tokenMode).mode === 'shared'

/**
 * sessionStorage-sleutel: een licentietoken legde in dit tabblad de modus `shared` op (#19).
 * Gedeeld door de shell en elke app op de origin (#106): wat de licentie in het ene pad oplegde,
 * geldt ook na een navigatie naar een ander pad in hetzelfde tabblad.
 */
export const LICENSE_SHARED_KEY = 'binnenzak_device_shared'

/** Legde een token in dit tabblad `shared` op? Elke aanwezige waarde telt (fail closed). */
export function readLicenseShared(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(LICENSE_SHARED_KEY) != null
  } catch {
    return false
  }
}

/**
 * De policy van een build, uit de waarde die Vite met `define` in de bundle zette (`raw`).
 * Valideert de waarde opnieuw, hoewel de build dat al deed. Waarom fail closed (shared) als dat
 * toch mislukt: dan is de bundle gemanipuleerd of kapot, en dan kiezen we de modus die niets op
 * het toestel laat staan. Terug naar `personal` kan nooit: resolveDevicePolicy laat shared winnen.
 * Hier in core (#106) zodat de shell en Gezinsplan exact dezelfde regel volgen.
 */
export function readBuildPolicy(raw: unknown, licenseShared: boolean): DevicePolicy {
  let build: DevicePolicy
  try {
    build = parseDeviceConfig(raw === null ? undefined : raw)
  } catch {
    build = { mode: 'shared', idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MINUTES * MINUTE, source: 'organisatie-config' }
  }
  return resolveDevicePolicy({ build, token: licenseShared ? { deviceMode: 'shared' } : undefined })
}
