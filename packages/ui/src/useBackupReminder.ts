/*
 * De hook van de back-upherinnering (#17, #174, B-03, ADR-0001); de logica en de uitleg staan in
 * @binnenzak/core (backupReminder.ts). Verhuisd uit Gezinsplan. Er staat blijvend alleen één getal
 * in `storage`, onder de sleutel van de app: geen inhoud, geen namen.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  isReminderDue,
  markChange,
  markExported,
  readBackupSince,
  type BackupStorageKind,
  type StorageLike,
} from '@binnenzak/core'

/** Hoe vaak een open tabblad opnieuw kijkt of de termijn verstreken is. */
const RECHECK_MS = 60 * 60 * 1000

export interface BackupReminderOptions {
  /** Sleutel van de app onder welke het tijdstip staat (bv. `gezinsplan_backup_since`). */
  storageKey: string
  /** Gezet door de oproeper: false in `shared`, tijdens het laden en in alleen-lezen. */
  enabled: boolean
  storage: StorageLike
  storageKind: BackupStorageKind
  /** Verandert van identiteit bij elke wijziging (ook ongedaan maken). */
  plan: unknown
  now?: () => number
}

export function useBackupReminder({ enabled, storage, storageKey, storageKind, plan, now = Date.now }: BackupReminderOptions) {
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
    () => setDue(enabled && isReminderDue(readBackupSince(storage, storageKey), nowRef.current(), storageKind)),
    [enabled, storage, storageKey, storageKind],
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
      markChange(storage, storageKey, lastChangeAt.current)
    }
  }, [enabled, storage, storageKey, storageKind, plan])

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
      markExported(storage, storageKey)
      const changed = lastChangeAt.current
      if (changed !== null && changed > snapshotAt) markChange(storage, storageKey, changed)
      lastChangeAt.current = null
      setDue(false)
    },
    [storage, storageKey],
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
    markExported(storage, storageKey)
    setDue(false)
  }, [storage, storageKey])

  return { due, exported, reset }
}
