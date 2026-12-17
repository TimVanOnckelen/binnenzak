/*
 * Back-upherinnering, de pure logica (#17, #174, B-03, ADR-0001). Verhuisd uit Gezinsplan; de hook
 * staat in @binnenzak/ui (useBackupReminder).
 *
 * Het plan staat alleen op dit toestel; wij bewaren niets voor de gebruiker. Daarom herinnert de
 * app eraan om een back-up te maken, na 7 dagen met wijzigingen en zonder back-up.
 *
 * Wat er blijvend staat: één getal onder een sleutel van de app, het tijdstip van de eerste
 * wijziging sinds de laatste back-up. Geen inhoud, geen namen, geen bestandsnaam. Een back-up wist
 * het getal. Geen herinnering in de modus `shared` en niet bij cloudopslag (B-03).
 */
import type { StorageLike } from './storage'

export const BACKUP_INTERVAL_DAYS = 7
export const BACKUP_INTERVAL_MS = BACKUP_INTERVAL_DAYS * 24 * 60 * 60 * 1000

/** Waar het plan bewaard wordt. Nu alleen lokaal; cloudopslag komt met de connectors (ADR-0002). */
export type BackupStorageKind = 'local' | 'cloud'

/** Het opgeslagen tijdstip, of null als er geen (geldig) is. Een kapotte waarde telt als afwezig. */
export function readBackupSince(storage: StorageLike, key: string): number | null {
  try {
    const raw = storage.getItem(key)
    if (raw === null || !/^\d{1,15}$/.test(raw)) return null
    return Number(raw)
  } catch {
    return null
  }
}

/** Onthoudt de eerste wijziging sinds de laatste back-up; een bestaand tijdstip blijft staan. */
export function markChange(storage: StorageLike, key: string, now: number): void {
  try {
    if (readBackupSince(storage, key) === null) storage.setItem(key, String(Math.floor(now)))
  } catch {
    // Een herinnering die niet bewaard kan worden, is geen reden om het bewerken te storen.
  }
}

/** Een back-up is gemaakt: er is niets meer om aan te herinneren tot de volgende wijziging. */
export function markExported(storage: StorageLike, key: string): void {
  try {
    storage.removeItem(key)
  } catch {
    // Zie markChange.
  }
}

export function isReminderDue(since: number | null, now: number, kind: BackupStorageKind): boolean {
  // Een tijdstip in de toekomst (klok teruggezet) geeft nooit een herinnering.
  return kind === 'local' && since !== null && now >= since && now - since >= BACKUP_INTERVAL_MS
}
