/*
 * Wat Signaleringsplan in de browser bewaart, voor het technische overzicht en de cookieverklaring (#188, #220, shell.md §2.2,
 * zoals components/infoStorage.ts in Gezinsplan).
 *
 * Waarom een fout bij een naam zonder rij: een sleutel of database die de app gebruikt maar niet
 * uitlegt, is een sleutel die de gebruiker en de DPO niet kennen (ADR-0001, ADR-0007). De test
 * infoStorage.test.tsx vergelijkt deze lijst met wat de app echt schrijft en opent.
 */
import { LICENSE_SHARED_KEY, RECENT_DATABASE, keyDatabaseName } from '@binnenzak/core'
import { databaseName } from '@binnenzak/connectors'
import { LICENSE_TOKEN_KEY } from '@binnenzak/license'
import { t } from '../i18n'
import { APP_ID } from '../format/signaleringsplan'
import { BACKUP_SINCE_KEY } from '../backupReminder'
import { IDB_DATABASES, LOCAL_STORAGE_KEYS, PASSKEY_OFF_FLAG, SESSION_STORAGE_KEYS } from '../storage'

/** Eén database of sleutel, met doel, bewaartermijn en wat er op een gedeeld toestel mee gebeurt. */
export interface InfoStorageEntry {
  name: string
  purpose: string
  duration: string
  /** Wat er in de modus `shared` met deze naam gebeurt (B-01, ADR-0007). */
  shared: string
}

export interface InfoStorage {
  databases: readonly InfoStorageEntry[]
  localKeys: readonly InfoStorageEntry[]
  sessionKeys: readonly InfoStorageEntry[]
}

type Known = Record<string, Omit<InfoStorageEntry, 'name'>>

/** Doel en termijn per naam. Een naam die hier ontbreekt, geeft een fout (en een falende test). */
function describeEach(names: readonly string[], known: Known): InfoStorageEntry[] {
  return names.map((name) => {
    // Object.hasOwn: een naam als `toString` mag geen eigenschap van het prototype vinden.
    const info = Object.hasOwn(known, name) ? known[name] : undefined
    if (!info) throw new TypeError(`Geen doel en bewaartermijn voor ${name}: voeg ze toe aan het technische overzicht.`)
    return { name, ...info }
  })
}

/** De databases en sleutels van Signaleringsplan, elk met doel, termijn en de modus `shared`. */
export function signaleringsplanStorage(
  databases: readonly string[] = IDB_DATABASES,
  localKeys: readonly string[] = LOCAL_STORAGE_KEYS,
  sessionKeys: readonly string[] = SESSION_STORAGE_KEYS,
): InfoStorage {
  const nietInGedeeld = t('info.gedeeldNiet')
  return {
    databases: describeEach(databases, {
      [databaseName(APP_ID)]: { purpose: t('info.planDoel'), duration: t('info.planDuur'), shared: nietInGedeeld },
      [keyDatabaseName(APP_ID)]: { purpose: t('info.sleutelDoel'), duration: t('info.sleutelDuur'), shared: nietInGedeeld },
      [RECENT_DATABASE]: { purpose: t('info.recentDoel'), duration: t('info.recentDuur'), shared: nietInGedeeld },
    }),
    localKeys: describeEach(localKeys, {
      [BACKUP_SINCE_KEY]: { purpose: t('info.backupDoel'), duration: t('info.backupDuur'), shared: nietInGedeeld },
      // In `shared` staat de token alleen in het geheugen (licentietoken §9); wipeOrigin wist de rest.
      [LICENSE_TOKEN_KEY]: { purpose: t('licentie.cookieDoel'), duration: t('licentie.cookieDuur'), shared: t('licentie.cookieGedeeld') },
    }),
    sessionKeys: describeEach(sessionKeys, {
      // In `shared` is er geen sleutelring en dus geen passkey: de vlag komt er nooit.
      [PASSKEY_OFF_FLAG]: { purpose: t('info.passkeyUitDoel'), duration: t('info.passkeyUitDuur'), shared: nietInGedeeld },
      [LICENSE_SHARED_KEY]: { purpose: t('info.gedeeldVlagDoel'), duration: t('info.gedeeldVlagDuur'), shared: t('info.gedeeldVlagBlijft') },
    }),
  }
}

/** Alle namen uit de inventaris, voor de tests die ze vergelijken met wat de app gebruikt. */
export const inventoryNames = (s: InfoStorage): string[] => [...s.databases, ...s.localKeys, ...s.sessionKeys].map((e) => e.name)
