import { RECENT_DATABASE, keyDatabaseName } from '@binnenzak/core'
import { databaseName } from '@binnenzak/connectors'
import { LICENSE_TOKEN_KEY } from '@binnenzak/license'
import { t } from '../i18n'
import { APP_ID } from '../format/gezinsplan'
import { BACKUP_SINCE_KEY } from '../backupReminder'
import { IDB_DATABASES, LOCAL_STORAGE_KEYS } from '../usePlanStore'

/** Eén database of sleutel in de cookieverklaring, met doel en bewaartermijn. */
export interface InfoStorageEntry {
  name: string
  purpose: string
  duration: string
}

/**
 * Wat de app in de browser bewaart, voor de cookieverklaring: per database en per sleutel de naam,
 * het doel en de bewaartermijn, zodat het kader ook voor andere apps werkt. Een rij zonder doel kan
 * dus niet bestaan; een naam zonder rij komt niet in de verklaring (ADR-0001, ADR-0007).
 */
export interface InfoStorage {
  databases: readonly InfoStorageEntry[]
  localKeys: readonly InfoStorageEntry[]
}

/** Doel en termijn per naam. Een naam die hier ontbreekt, geeft een fout (en een falende test). */
function describeEach(names: readonly string[], known: Record<string, Omit<InfoStorageEntry, 'name'>>): InfoStorageEntry[] {
  return names.map((name) => {
    const info = Object.hasOwn(known, name) ? known[name] : undefined
    if (!info) throw new TypeError(`Geen doel en bewaartermijn voor ${name}: voeg ze toe aan de cookieverklaring.`)
    return { name, ...info }
  })
}

/** De databases en sleutels die Gezinsplan zelf schrijft, elk met doel en termijn. */
export function gezinsplanStorage(
  databases: readonly string[] = IDB_DATABASES,
  localKeys: readonly string[] = LOCAL_STORAGE_KEYS,
): InfoStorage {
  return {
    databases: describeEach(databases, {
      [databaseName(APP_ID)]: { purpose: t('infoDialog.t38'), duration: t('infoDialog.t39') },
      [keyDatabaseName(APP_ID)]: { purpose: t('versleuteling.info.sleutelDoel'), duration: t('versleuteling.info.sleutelDuur') },
      [RECENT_DATABASE]: { purpose: t('infoDialog.recentDoel'), duration: t('infoDialog.recentDuur') },
    }),
    localKeys: describeEach(localKeys, {
      gezinsplan_page_size: { purpose: t('infoDialog.t40'), duration: t('infoDialog.t43') },
      gezinsplan_page_orientation: { purpose: t('infoDialog.t44'), duration: t('infoDialog.t43') },
      [BACKUP_SINCE_KEY]: { purpose: t('infoDialog.t41'), duration: t('infoDialog.t42') },
      [LICENSE_TOKEN_KEY]: { purpose: t('licentie.cookieDoel'), duration: t('licentie.cookieDuur') },
    }),
  }
}
