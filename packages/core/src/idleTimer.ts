/*
 * Inactiviteit in de modus `shared` (#13, ADR-0007): na `timeoutMs` zonder activiteit wordt
 * alles gewist, met een waarschuwing vooraf.
 *
 * Puur: de klok wordt geïnjecteerd, de app beslist wat activiteit is en wanneer `check` loopt.
 * Waarom een deadline-tijdstempel en geen enkele `setTimeout`: browsers vertragen timers in een
 * tabblad op de achtergrond (tot eens per minuut of meer), en een laptop kan slapen. Bij elke
 * controle vergelijken we met de klok, zodat een vertraagde timer nooit te laat wist.
 */

/** Hoe lang vooraf de waarschuwing komt. */
export function warningLeadMs(timeoutMs: number): number {
  // WCAG 2.2.1: de gebruiker krijgt minstens 20 s om te verlengen. Standaard 60 s; bij een
  // korte timeout een derde ervan, zodat de waarschuwing niet het grootste deel van de tijd staat.
  return Math.min(60_000, Math.max(20_000, Math.floor(timeoutMs / 3)))
}

/** Maximale tijd tussen twee controles, ook als er geen overgang nadert. */
export const MAX_CHECK_INTERVAL_MS = 15_000

export type IdleState = 'active' | 'warning' | 'expired'

export interface IdleTimerOptions {
  timeoutMs: number
  now: () => number
  /** De waarschuwing begint; `msLeft` is de tijd tot het wissen. */
  onWarn: (msLeft: number) => void
  /** De deadline is voorbij. Wordt hoogstens één keer opgeroepen. */
  onExpire: () => void
  /** De gebruiker koos "verder" tijdens de waarschuwing. */
  onResume?: () => void
}

export interface IdleTimer {
  /** Activiteit van de gebruiker. Telt niet tijdens de waarschuwing: daar telt alleen `extend`. */
  activity(): void
  /** "Ik werk verder": de waarschuwing sluit en de timer begint opnieuw. */
  extend(): void
  /** Vergelijkt met de klok en roept zo nodig `onWarn` of `onExpire` op. */
  check(): void
  /** Hoe lang tot de volgende controle zinvol is (hoogstens MAX_CHECK_INTERVAL_MS). */
  nextCheckInMs(): number
  state(): IdleState
  stop(): void
}

export function createIdleTimer(opts: IdleTimerOptions): IdleTimer {
  const { timeoutMs, now } = opts
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new RangeError('timeoutMs moet groter dan 0 zijn')
  const lead = warningLeadMs(timeoutMs)
  let deadline = now() + timeoutMs
  let state: IdleState = 'active'
  let stopped = false

  const restart = () => {
    deadline = now() + timeoutMs
    state = 'active'
  }

  const timer: IdleTimer = {
    activity() {
      // Waarom niet tijdens de waarschuwing: een toevallige toets of tik van iemand anders aan
      // een gedeelde pc mag de sessie niet stil verlengen. Verlengen is een bewuste keuze.
      if (stopped || state !== 'active') return
      // Na een slaapstand of een vertraagde timer kan de deadline al (bijna) voorbij zijn: dan eerst
      // de klok volgen, nooit stil verlengen. Anders verlengt één toets van een collega de sessie (ADR-0007).
      if (now() >= deadline - lead) {
        timer.check()
        return
      }
      restart()
    },
    extend() {
      if (stopped || state === 'expired') return
      if (now() >= deadline) {
        timer.check()
        return
      }
      const wasWarning = state === 'warning'
      restart()
      if (wasWarning) opts.onResume?.()
    },
    check() {
      if (stopped || state === 'expired') return
      const t = now()
      if (t >= deadline) {
        state = 'expired'
        opts.onExpire()
      } else if (state === 'active' && t >= deadline - lead) {
        state = 'warning'
        opts.onWarn(deadline - t)
      }
    },
    nextCheckInMs() {
      const t = now()
      const next = state === 'active' ? deadline - lead : deadline
      return Math.max(0, Math.min(MAX_CHECK_INTERVAL_MS, next - t))
    },
    state: () => state,
    stop() {
      stopped = true
    },
  }
  return timer
}
