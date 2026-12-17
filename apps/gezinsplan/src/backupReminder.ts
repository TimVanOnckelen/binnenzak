/*
 * Back-upherinnering van Gezinsplan (#17, B-03, ADR-0001). De logica staat sinds #174 in
 * @binnenzak/core (backupReminder.ts) en de hook in @binnenzak/ui (useBackupReminder); hier staat
 * alleen wat bij Gezinsplan hoort: de sleutel onder welke het tijdstip staat.
 */
import {
  BACKUP_INTERVAL_DAYS,
  BACKUP_INTERVAL_MS,
  isReminderDue,
  markChange as coreMarkChange,
  markExported as coreMarkExported,
  readBackupSince as coreReadBackupSince,
  type BackupStorageKind,
  type StorageLike,
} from '@binnenzak/core'
import { useBackupReminder as useUiBackupReminder, type BackupReminderOptions as UiOptions } from '@binnenzak/ui'

export const BACKUP_SINCE_KEY = 'gezinsplan_backup_since'
export { BACKUP_INTERVAL_DAYS, BACKUP_INTERVAL_MS, isReminderDue, type BackupStorageKind }

export const readBackupSince = (storage: StorageLike): number | null => coreReadBackupSince(storage, BACKUP_SINCE_KEY)
export const markChange = (storage: StorageLike, now: number): void => coreMarkChange(storage, BACKUP_SINCE_KEY, now)
export const markExported = (storage: StorageLike): void => coreMarkExported(storage, BACKUP_SINCE_KEY)

export type BackupReminderOptions = Omit<UiOptions, 'storageKey'>

export const useBackupReminder = (options: BackupReminderOptions) => useUiBackupReminder({ ...options, storageKey: BACKUP_SINCE_KEY })
