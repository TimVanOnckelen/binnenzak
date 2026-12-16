/*
 * De IndexedDB-databases van één app (#172, verhuisd uit Gezinsplan, usePlanStore.ts).
 *
 * Waarom in connectors: de naam van de plan-database komt van de IndexedDB-connector, die van de
 * sleutels en de recente lijst uit core. Alleen hier kennen we ze alle drie zonder cyclus.
 * Waarom een lijst per app: browsers zonder `indexedDB.databases()` wissen in de modus `shared`
 * enkel wat we kennen (ADR-0007), en de cookieverklaring somt ze op.
 * Restrisico: in zo'n browser wist app A niet de databases van app B. Zie de PR van #172.
 */
import { RECENT_DATABASE, keyDatabaseName } from '@binnenzak/core'
import { databaseName } from './indexeddb'

/** Het document, de toestelsleutel die het versleutelt (#12), en de recente lijst (#104). */
export const appDatabases = (app: string): string[] => [databaseName(app), keyDatabaseName(app), RECENT_DATABASE]
