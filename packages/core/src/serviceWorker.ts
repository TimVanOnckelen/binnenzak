/*
 * Registratie van de service worker (#108, ADR-0017, shell.md §7).
 *
 * Eén worker, `/sw.js`, scope `/`, gedeeld door de launcher en elke app op deze origin. Alleen in de
 * modus `personal`: in `shared` is er geen worker (shell.md §7.4), want een worker vult na het wissen
 * zijn cache opnieuw, terwijl ADR-0007 een lege Cache Storage eist. Het wissen (wipe.ts, stap
 * `service-worker`) heft een bestaande registratie op.
 *
 * Puur in de zin van de regels van dit pakket: de browser-API wordt geïnjecteerd.
 * Privacy (ADR-0001): de log krijgt alleen een foutnaam uit de allowlist (safeErrorName), nooit een
 * foutboodschap (die kan een URL of andere tekst citeren).
 */
import type { DeviceMode } from './devicePolicy'
import { safeErrorName } from './wipe'

export const SW_PAD = '/sw.js'
export const SW_SCOPE = '/'

export interface WorkerContainer {
  register(scriptURL: string, options: { scope: string }): Promise<unknown>
}

export interface RegistreerWorkerOpties {
  mode: DeviceMode
  /** `navigator.serviceWorker`, of undefined als de browser het niet heeft. */
  serviceWorker: WorkerContainer | undefined
  /** Krijgt alleen een veilige foutnaam. Standaard console.warn. */
  log?: (errorName: string) => void
  /**
   * Mag de worker nog blijven, nu register() klaar is? Waarom deze tweede controle: register() is
   * asynchroon, en intussen kan de modus `shared` geworden zijn (een gecachete token die het
   * oplegt, een ander tabblad dat escaleert). Een worker die dan blijft staan, vult zijn cache na
   * het wissen opnieuw (shell.md §7.4, ADR-0007). Gooit de functie, dan telt dat als nee.
   */
  magNog?: () => boolean
}

/**
 * De registratie die nog loopt in deze pagina, of null. Waarom bijhouden: getRegistrations() ziet
 * een registratie die nog bezig is niet altijd, dus wipeOrigin wacht er eerst op (wachtOpWorker).
 */
let lopend: Promise<unknown> | null = null

/** Wacht tot een lopende registratie van deze pagina afgerond is (gelukt of niet). Gooit nooit. */
export async function lopendeWorkerRegistratie(): Promise<void> {
  try {
    await lopend
  } catch {
    // Een mislukte registratie laat niets achter om op te wachten.
  }
}

/**
 * Registreert de worker in exact `personal`; geeft true als de registratie lukte.
 * Waarom een fout stil blijft: zonder worker werkt alles zoals voorheen, alleen niet offline
 * (bv. de Edge Rule voor /sw.js ontbreekt, dan faalt de worker veilig, shell.md §7.3).
 */
export async function registreerWorker({ mode, serviceWorker, log, magNog }: RegistreerWorkerOpties): Promise<boolean> {
  // Alles behalve exact 'personal' telt als gedeeld (fail closed), zoals in devicePolicy.
  if (mode !== 'personal' || !serviceWorker) return false
  const meld = log ?? ((name: string) => console.warn('Service worker: registratie mislukt:', name))
  let registratie: unknown
  try {
    const bezig = Promise.resolve().then(() => serviceWorker.register(SW_PAD, { scope: SW_SCOPE }))
    lopend = bezig
    registratie = await bezig
  } catch (error) {
    meld(safeErrorName(error))
    return false
  }
  let mag = true
  try {
    mag = magNog ? magNog() === true : true
  } catch {
    mag = false
  }
  if (mag) return true
  // De modus werd intussen `shared`: deze registratie meteen opheffen. Het wissen van die modus
  // heft ook alles op; dit is het tweede slot, voor het geval het wissen de nieuwe registratie
  // nog niet zag.
  try {
    const unregister = (registratie as { unregister?: unknown } | null)?.unregister
    if (typeof unregister === 'function') await (unregister as () => Promise<unknown>).call(registratie)
  } catch (error) {
    meld(safeErrorName(error))
  }
  return false
}
