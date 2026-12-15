/*
 * De inactiviteitstimer aan een pagina koppelen (#13, #106, ADR-0007, B-01, B-46, shell.md §4.5).
 *
 * idleTimer.ts is puur (geen DOM). Dit is de laag erboven die Gezinsplan en de shell allebei
 * gebruiken: welke events activiteit zijn, wanneer we de klok controleren en hoe we na een
 * slaapstand of een tabblad op de achtergrond bijbenen. Waarom gedeeld: shell.md §4.5 eist dezelfde
 * timer op elke pagina in `shared`; twee kopieën van deze bedrading lopen uiteen.
 *
 * Elk tabblad apart (B-46): de listeners hangen alleen aan dit venster en er gaat niets over het
 * sessiekanaal of via opslag. Waarom: anders blijft een vergeten tabblad van een vorige gebruiker
 * open zolang iemand anders in een ander tabblad werkt.
 */
import { createIdleTimer } from './idleTimer'

/** Activiteit. Bewust geen mousemove: een bewegende muis is geen werk. */
export const IDLE_ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'wheel', 'touchstart', 'input'] as const

export interface IdleWatchOptions {
  timeoutMs: number
  /** De waarschuwing begint; `msLeft` is de tijd tot het wissen. */
  onWarn: (msLeft: number) => void
  /** De gebruiker koos "verder" tijdens de waarschuwing. */
  onResume: () => void
  /** De deadline is voorbij. Hoogstens één keer. */
  onExpire: () => void
  now?: () => number
  /** Injecteerbaar voor tests; standaard het eigen venster. */
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>
  doc?: Pick<Document, 'addEventListener' | 'removeEventListener'>
}

export interface IdleWatch {
  /** "Ik werk verder". */
  extend(): void
  stop(): void
}

export function watchIdle({
  timeoutMs,
  onWarn,
  onResume,
  onExpire,
  now = () => Date.now(),
  win = window,
  doc = document,
}: IdleWatchOptions): IdleWatch {
  const timer = createIdleTimer({ timeoutMs, now, onWarn, onResume, onExpire })
  let handle: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  // Een korte timeout naar het volgende overgangsmoment (hoogstens 15 s). Waarom niet één
  // setTimeout tot de deadline: zie idleTimer.ts (vertraagde timers op de achtergrond).
  const schedule = () => {
    clearTimeout(handle)
    if (stopped || timer.state() === 'expired') return
    handle = setTimeout(tick, Math.max(50, timer.nextCheckInMs()))
  }
  const tick = () => {
    timer.check()
    schedule()
  }
  const onActivity = () => timer.activity()
  // Terug naar het tabblad, focus of terug uit de bfcache: meteen met de klok vergelijken.
  const onWake = () => tick()
  for (const e of IDLE_ACTIVITY_EVENTS) win.addEventListener(e, onActivity, { capture: true, passive: true })
  doc.addEventListener('visibilitychange', onWake)
  win.addEventListener('focus', onWake)
  win.addEventListener('pageshow', onWake)
  schedule()
  return {
    extend: () => timer.extend(),
    stop() {
      if (stopped) return
      stopped = true
      clearTimeout(handle)
      timer.stop()
      for (const e of IDLE_ACTIVITY_EVENTS) win.removeEventListener(e, onActivity, { capture: true })
      doc.removeEventListener('visibilitychange', onWake)
      win.removeEventListener('focus', onWake)
      win.removeEventListener('pageshow', onWake)
    },
  }
}
