/*
 * De enige plek waar Signaleringsplan zijn opslag samenstelt (#177, ADR-0002).
 *
 * Waarom hier niets nieuws staat: opslag, versleuteling en bestanden komen uit @binnenzak/core en
 * @binnenzak/connectors (#172). De app kiest alleen welke bouwstenen, met haar eigen app-ID. Zo is
 * er geen tweede kopie van de volgorde van bewaren, de sleutelring of de bestandsconnector die uit
 * de pas kan lopen met die van Gezinsplan. De app bevat geen netwerkcode (privacy-guard, ESLint).
 */
import {
  activeLink,
  appDatabases,
  classifyFileError,
  createAppKeyring,
  createFileConnector,
  createMemoryConnector,
  type AppKeyring,
  type FileConnector,
  type FileLink,
  type LocalStore,
} from '@binnenzak/connectors'
import { LICENSE_SHARED_KEY, stripBom, takeFlag, type DeviceMode } from '@binnenzak/core'
import { LICENSE_TOKEN_KEY } from '@binnenzak/license'
import { APP_ID, type OpenedPlan } from './format/signaleringsplan'
import { BACKUP_SINCE_KEY } from './backupReminder'

export { activeLink, classifyFileError, type FileLink }

/**
 * De IndexedDB-databases van deze app: het plan, de toestelsleutel en de recente lijst. Wissen
 * gebruikt ORIGIN_DATABASES uit core (alle apps op de origin), niet deze lijst. appDatabases
 * gooit als de app-ID niet in STORAGE_APP_IDS staat: zo kan deze app niets bewaren dat een andere
 * app in een browser zonder `indexedDB.databases()` niet zou wissen (ADR-0007, B-58).
 */
export const IDB_DATABASES = appDatabases(APP_ID)

/**
 * sessionStorage-vlag na "Opnieuw beginnen" op het ontgrendelscherm (versleuteling.md §11 punt 13),
 * zoals in Gezinsplan. De waarde is altijd `1`: geen inhoud, geen naam, geen id (ADR-0001).
 */
export const PASSKEY_OFF_FLAG = 'binnenzak_signaleringsplan_passkey_uit'

/**
 * De localStorage- en sessionStorage-sleutels die deze app schrijft of leest (#188). Het technische
 * overzicht (InfoDialog) toont ze met doel en termijn; infoStorage.test.tsx vergelijkt ze met wat de
 * app echt gebruikt. Een nieuwe sleutel komt hier, in infoStorage.ts en in shell.md §2.2 (regel 1).
 * - `signaleringsplan_backup_since`: één tijdstip voor de back-upherinnering (B-03), niet in `shared`.
 * - `binnenzak_license_token`: het ondertekende licentiebewijs (#187, ADR-0005), alleen bij aanmelden via
 *   de organisatie en nooit in `shared` (alleen geheugen, ADR-0007).
 * - `binnenzak_signaleringsplan_passkey_uit`: de vlag hierboven.
 * - `binnenzak_device_shared`: gezet door de shell of een andere app als de licentie `shared`
 *   oplegde; deze app leest ze alleen (readBuildPolicy) en kan er de modus alleen strenger mee maken.
 */
export const LOCAL_STORAGE_KEYS: readonly string[] = Object.freeze([BACKUP_SINCE_KEY, LICENSE_TOKEN_KEY])
export const SESSION_STORAGE_KEYS: readonly string[] = Object.freeze([PASSKEY_OFF_FLAG, LICENSE_SHARED_KEY])

/** Leest en wist de vlag in één keer, zodat de melding maar één keer verschijnt. */
export const takePasskeyOffNotice = (): boolean => takeFlag(PASSKEY_OFF_FLAG)

let keyring: AppKeyring | null = null

/**
 * De sleutelring van dit tabblad (versleuteling.md §3), lui aangemaakt bij het eerste gebruik.
 * Waarom één per tabblad: twee zouden twee DEK's in het geheugen houden, of een race geven bij de
 * eerste sleutel. Waarom lui: aanmaken opent nog niets, en in de modus `shared` mag er nooit een
 * sleutelring of IndexedDB zijn (§7 punt 12); storeFor roept dit daar dus nooit aan.
 * De app-ID bepaalt de databasenamen, de AAD van de records, de HKDF-info en de naam van de
 * passkey ("Signaleringsplan op dit toestel"): zo kan een sleutel van Gezinsplan nooit een record
 * van deze app openen, of omgekeerd.
 */
export function getKeyring(): AppKeyring {
  if (keyring) return keyring
  keyring = createAppKeyring({
    app: APP_ID,
    // Alleen een vaste tekst en een foutnaam uit de allowlist, nooit een id (ADR-0001).
    log: (_op, errorName) => console.warn('Recente lijst wissen mislukt:', errorName),
  })
  return keyring
}

/**
 * Waar het plan lokaal staat, volgens de modus (ADR-0007):
 * - `personal`: versleuteld in IndexedDB, via de sleutelring (ADR-0004 laag 1, B-04);
 * - `shared`: alleen in het geheugen van dit tabblad. Geen sleutelring, geen IndexedDB.
 * Alles wat niet exact `personal` is, telt als `shared` (fail closed, zoals core).
 */
export function storeFor(mode: DeviceMode, keyringOf: () => AppKeyring = getKeyring): LocalStore {
  if (mode !== 'personal') return createMemoryConnector()
  return keyringOf().store
}

/**
 * Bestanden op de schijf van de gebruiker. De connector kiest zelf, op feature-detectie en nooit op
 * de user-agent, tussen de File System Access API en de terugval met upload en download voor
 * Safari, iPad en Firefox (B-06). Alleen `.binnenzak`: Signaleringsplan heeft geen oud formaat.
 */
export const createFiles = (): FileConnector => createFileConnector()

/**
 * Mag "Bewaren als bestand" later terugschrijven naar het bestand dat net geopend werd? Dezelfde
 * regels als in Gezinsplan, voor een OpenedPlan van Signaleringsplan. Niet bij:
 * - een sjabloon: dat zou het sjabloon zelf overschrijven (spec §3.8);
 * - alleen-lezen: dat wordt nooit bewaard (ADR-0003 punt 4);
 * - een versleuteld bestand: terugschrijven zou het als klare tekst overschrijven, een stille
 *   klare kopie (versleuteling.md §4.1, spec §5.4).
 * Een oudere schemaVersion bestaat nog niet (versie 1 is de enige); komt er een migratie, dan hoort
 * die hier bij, zodat een oudere app het bestand daarna nog kan openen.
 */
export function canLinkOpenedFile(text: string, opened: OpenedPlan): boolean {
  return !opened.readOnly && !opened.encrypted && !opened.fromTemplate && stripBom(text).trimStart().startsWith('{')
}
