/*
 * Back-upherinnering in de gratis, lokale versie (#17, B-03, ADR-0001).
 *
 * Het plan staat alleen op dit toestel; wij bewaren niets voor de gebruiker. Daarom herinnert de
 * app eraan om een back-up (een .binnenzak-bestand) te maken, na 7 dagen met wijzigingen en
 * zonder back-up.
 *
 * Wat er blijvend staat: één getal in localStorage, het tijdstip van de eerste wijziging sinds de
 * laatste back-up. Geen inhoud, geen namen, geen bestandsnaam. Een back-up wist het getal.
 * Waarom het tijdstip van de eerste wijziging en niet van de laatste back-up: zonder wijziging
 * valt er niets te herinneren, en met één getal bewaren we zo weinig mogelijk.
 *
 * Geen herinnering in de modus `shared` (daar staat niets blijvend; pageStorage is dan
 * NO_STORAGE) en niet bij cloudopslag (B-03): daar bewaart de cloud het plan al.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { StorageLike } from './format/storageMigration'

export const BACKUP_SINCE_KEY = 'gezinsplan_backup_since'
export const BACKUP_INTERVAL_DAYS = 7
export const BACKUP_INTERVAL_MS = BACKUP_INTERVAL_DAYS * 24 * 60 * 60 * 1000
/** Hoe vaak een open tabblad opnieuw kijkt of de termijn verstreken is. */
const RECHECK_MS = 60 * 60 * 1000

/** Waar het plan bewaard wordt. Nu alleen lokaal; cloudopslag komt met de connectors (ADR-0002). */
export type BackupStorageKind = 'local' | 'cloud'

/** Het opgeslagen tijdstip, of null als er geen (geldig) is. Een kapotte waarde telt als afwezig. */
export function readBackupSince(storage: StorageLike): number | null {
  try {
    const raw = storage.getItem(BACKUP_SINCE_KEY)
    if (raw === null || !/^\d{1,15}$/.test(raw)) return null
    return Number(raw)
  } catch {
    return null
  }
}

/** Onthoudt de eerste wijziging sinds de laatste back-up; een bestaand tijdstip blijft staan. */
export function markChange(storage: StorageLike, now: number): void {
  try {
    if (readBackupSince(storage) === null) storage.setItem(BACKUP_SINCE_KEY, String(Math.floor(now)))
  } catch {
    // Een herinnering die niet bewaard kan worden, is geen reden om het bewerken te storen.
  }
}

/** Een back-up is gemaakt: er is niets meer om aan te herinneren tot de volgende wijziging. */
export function markExported(storage: StorageLike): void {
  try {
    storage.removeItem(BACKUP_SINCE_KEY)
  } catch {
    // Zie markChange.
  }
}

export function isReminderDue(since: number | null, now: number, kind: BackupStorageKind): boolean {
  // Een tijdstip in de toekomst (klok teruggezet) geeft nooit een herinnering.
  return kind === 'local' && since !== null && now >= since && now - since >= BACKUP_INTERVAL_MS
}

export interface BackupReminderOptions {
  /** Gezet door de oproeper: false in `shared`, tijdens het laden en in alleen-lezen. */
  enabled: boolean
  storage: StorageLike
  storageKind: BackupStorageKind
  /** Verandert van identiteit bij elke wijziging (ook ongedaan maken). */
  plan: unknown
  now?: () => number
}

export function useBackupReminder({ enabled, storage, storageKind, plan, now = Date.now }: BackupReminderOptions) {
  const [due, setDue] = useState(false)
  const nowRef = useRef(now)
  useEffect(() => {
    nowRef.current = now
  })
  // Het plan bij het inschakelen is het geladen plan: dat is geen wijziging.
  const baseline = useRef<unknown>(undefined)
  // Tijdstip van de laatste wijziging in dit tabblad, om een back-up tegen te toetsen.
  const lastChangeAt = useRef<number | null>(null)

  const evaluate = useCallback(
    () => setDue(enabled && isReminderDue(readBackupSince(storage), nowRef.current(), storageKind)),
    [enabled, storage, storageKind],
  )

  useEffect(() => {
    if (!enabled || storageKind !== 'local') {
      baseline.current = undefined
      return
    }
    if (baseline.current === undefined) baseline.current = plan
    else if (baseline.current !== plan) {
      baseline.current = plan
      lastChangeAt.current = nowRef.current()
      markChange(storage, lastChangeAt.current)
    }
  }, [enabled, storage, storageKind, plan])

  useEffect(() => {
    // Het tijdstip staat in externe opslag (localStorage) en de klok loopt buiten React: de
    // state volgt die twee bronnen, dus een setState in deze effect is hier bedoeld.
    evaluate()
    if (!enabled) return
    const handle = setInterval(evaluate, RECHECK_MS)
    return () => clearInterval(handle)
  }, [enabled, evaluate, plan])

  /**
   * Aanroepen nadat het plan als bestand bewaard is, met het tijdstip waarop de momentopname
   * genomen werd. Het bewaren kan even duren (bestandskiezer, schrijftoestemming); wat in die tijd
   * gewijzigd werd, zit niet in het bestand. Dan blijft er een herinnering lopen vanaf die wijziging.
   */
  const exported = useCallback(
    (snapshotAt: number = nowRef.current()) => {
      markExported(storage)
      const changed = lastChangeAt.current
      if (changed !== null && changed > snapshotAt) markChange(storage, changed)
      lastChangeAt.current = null
      setDue(false)
    },
    [storage],
  )

  /**
   * Aanroepen vlak voor 'alles wissen'. Waarom: de store wist de sleutel en zet een nieuw, leeg
   * plan met een nieuwe identiteit. Zonder reset zou de baseline-effect dat als wijziging zien en
   * het tijdstip meteen opnieuw schrijven, zodat na het wissen toch weer iets in localStorage
   * staat en er na 7 dagen een herinnering komt voor een leeg plan. Met de reset wordt het
   * volgende plan (het lege) de nieuwe baseline; pas een echte wijziging daarna telt weer.
   * Ook hier wissen we het tijdstip zelf, zodat de herinnering niet afhangt van de volgorde in
   * de store.
   */
  const reset = useCallback(() => {
    baseline.current = undefined
    lastChangeAt.current = null
    markExported(storage)
    setDue(false)
  }, [storage])

  return { due, exported, reset }
}
