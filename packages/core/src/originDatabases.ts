/*
 * De IndexedDB-databases van alle binnenzak-apps op deze origin (reviewbevinding #172,
 * ADR-0007, B-58).
 *
 * Waarom één lijst voor alle apps: de apps en de shell delen één origin en dus één opslag. Een
 * browser zonder `indexedDB.databases()` (Firefox < 126) wist alleen de namen die we meegeven.
 * Gaf elke app enkel haar eigen namen mee, dan bleef na "alles wissen" in app A het versleutelde
 * document van app B staan, met de toestelsleutel die het opent. Op een gedeeld toestel kan de
 * volgende gebruiker het dan openen, terwijl het eindscherm zegt dat alles gewist is.
 *
 * Waarom in core: de shell importeert de connectors niet (die opent ze nooit), en core kent de
 * sleutels en de recente lijst al. Waarom een vaste lijst die mee gebouwd wordt en nooit
 * opgehaald: een lijst van een server zou netwerkverkeer en een nieuwe vertrouwensbron vragen
 * (ADR-0001).
 *
 * Wie een app met opslag toevoegt, voegt haar ID hier toe. @binnenzak/connectors weigert de
 * databases van een app die hier niet staat (appDatabases), zodat dat niet vergeten kan worden.
 * Een database wissen die (nog) niet bestaat, is onschuldig: deleteDatabase lukt dan gewoon.
 */
import { keyDatabaseName } from './crypto/keystore'
import { RECENT_DATABASE } from './recent'

/**
 * De apps die iets op het toestel bewaren. Het Signaleringsplan staat er al in: het wordt tijdens
 * de pilot gebouwd, en zo wist Gezinsplan zijn databases vanaf de eerste versie mee.
 */
export const STORAGE_APP_IDS: readonly string[] = Object.freeze(['gezinsplan', 'signaleringsplan'])

/** Staat deze app-ID in de registry? */
export const isStorageApp = (app: string): boolean => STORAGE_APP_IDS.includes(app)

/** De documentdatabase van een app (architectuur §5.4). De IndexedDB-connector gebruikt dezelfde naam. */
export const appDocumentDatabase = (app: string): string => `binnenzak-${app}`

/** Het document en de toestelsleutel die het versleutelt (#12), zonder de gedeelde recente lijst. */
export const appOwnDatabases = (app: string): string[] => [appDocumentDatabase(app), keyDatabaseName(app)]

/** Alles wat een wis zeker moet raken, ook als `indexedDB.databases()` ontbreekt of faalt. */
export const ORIGIN_DATABASES: readonly string[] = Object.freeze([...STORAGE_APP_IDS.flatMap(appOwnDatabases), RECENT_DATABASE])
