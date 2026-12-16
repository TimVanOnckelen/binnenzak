/*
 * De IndexedDB-databases van één app (#172, verhuisd uit Gezinsplan, usePlanStore.ts).
 *
 * Waarom in connectors: de naam van de plan-database komt van de IndexedDB-connector, die van de
 * sleutels en de recente lijst uit core. Alleen hier kennen we ze alle drie zonder cyclus.
 * Waarom een lijst per app: de cookieverklaring van een app somt haar eigen databases op.
 *
 * Wissen gebruikt deze lijst NIET, maar ORIGIN_DATABASES uit core: die bevat de databases van
 * elke app op de origin (ADR-0007, B-58). Daarom weigert appDatabases een app die daar niet in
 * staat: zo'n app zou bewaren wat de andere apps in een browser zonder `indexedDB.databases()`
 * niet wissen.
 */
import { ORIGIN_DATABASES, RECENT_DATABASE, isStorageApp, keyDatabaseName } from '@binnenzak/core'
import { databaseName } from './indexeddb'

/** Het document, de toestelsleutel die het versleutelt (#12), en de recente lijst (#104). */
export const appDatabases = (app: string): string[] => {
  if (!isStorageApp(app)) throw new TypeError('Onbekende app: voeg haar ID toe aan STORAGE_APP_IDS in @binnenzak/core.')
  const lijst = [databaseName(app), keyDatabaseName(app), RECENT_DATABASE]
  // Vangnet: wat de app zelf opsomt, moet ook in de wislijst van de origin staan.
  if (!lijst.every((db) => ORIGIN_DATABASES.includes(db))) throw new TypeError('De databases van deze app ontbreken in ORIGIN_DATABASES.')
  return lijst
}
