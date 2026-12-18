/*
 * Back-upherinnering van Signaleringsplan (#178, B-03). De logica staat in @binnenzak/core
 * (backupReminder.ts) en de hook in @binnenzak/ui; hier alleen de sleutel van deze app. Er staat
 * blijvend alleen één getal (een tijdstip) in localStorage: geen inhoud, geen namen, geen id.
 * In de modus `shared` staat de herinnering uit, en het wissen bij de start ruimt localStorage op.
 */
import { useBackupReminder as useUiBackupReminder, type BackupReminderOptions as UiOptions } from '@binnenzak/ui'

export const BACKUP_SINCE_KEY = 'signaleringsplan_backup_since'

export type BackupReminderOptions = Omit<UiOptions, 'storageKey'>

export const useBackupReminder = (options: BackupReminderOptions) => useUiBackupReminder({ ...options, storageKey: BACKUP_SINCE_KEY })
