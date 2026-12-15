/*
 * Bewaartermijnen afdwingen zonder cron (#18, spec licentie-API §5.3 en §5.5, T5, T6).
 *
 * Hoogstens één keer per uur per isolate, na een succesvol antwoord. Waarom zonder cron: een
 * geplande taak zou een extra product of een extra toegang (CI met databasegegevens) vragen, en
 * CI krijgt nooit toegang tot de database (spec §8.2). Gevolg, aanvaard: zonder verkeer geen
 * opruiming, maar zonder verkeer komen er ook geen gegevens bij.
 */
import type { CleanupCutoffs, Repository } from './db/repository'
import { addDays, isoDate } from './token'

const INTERVAL_MS = 60 * 60 * 1000
/** Seats 90 dagen na de laatste activiteit (architectuur §7.5). */
export const SEAT_RETENTION_DAYS = 90
/** Auditregels 13 maanden (voorstel, spec open vraag 2). */
export const AUDIT_RETENTION_MONTHS = 13

export function minuteStamp(nowMs: number): string {
  return new Date(Math.floor(nowMs / 60_000) * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/**
 * Middernacht UTC van een dag (`JJJJ-MM-DD`), als tijdstip voor de auditregel `seat-bezet`.
 *
 * Waarom: spec §5.2 belooft "geen tijdstippen van aanmelding (alleen de dag)". Een aanmelding op
 * de minuut zou per gebruiker een werkpatroon (begin van de dienst) bijhouden, wat we voor
 * licenties niet nodig hebben (ADR-0005, dataminimalisatie). Hetzelfde ISO-formaat als
 * `minuteStamp`, zodat schema, OpenAPI en de opruiming op `at` ongewijzigd blijven.
 */
export function dayStamp(today: string): string {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(today)) throw new TypeError('dag')
  return `${today}T00:00:00Z`
}

export function cutoffs(nowMs: number): CleanupCutoffs {
  const today = isoDate(Math.floor(nowMs / 1000))
  const audit = new Date(nowMs)
  audit.setUTCMonth(audit.getUTCMonth() - AUDIT_RETENTION_MONTHS)
  return {
    seatsBefore: addDays(today, -SEAT_RETENTION_DAYS),
    auditBefore: minuteStamp(audit.getTime()),
    rateLimitBefore: Math.floor(nowMs / 1000) - 3600,
    at: minuteStamp(nowMs),
  }
}

export interface Cleanup {
  /** Voert de opruiming uit als het meer dan een uur geleden is. Gooit nooit. */
  maybeRun(): Promise<'uitgevoerd' | 'overgeslagen' | 'mislukt'>
}

export function createCleanup(repo: Repository, now: () => number): Cleanup {
  let last = -Infinity
  return {
    async maybeRun() {
      const t = now()
      if (t - last < INTERVAL_MS) return 'overgeslagen'
      last = t
      try {
        await repo.cleanup(cutoffs(t))
        return 'uitgevoerd'
      } catch {
        // Een mislukte opruiming mag het antwoord aan de gebruiker niet breken; het volgende uur
        // probeert een request het opnieuw.
        return 'mislukt'
      }
    },
  }
}
