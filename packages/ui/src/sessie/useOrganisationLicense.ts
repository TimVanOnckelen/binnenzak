/*
 * De licentiekoppeling van een app (#19, spec licentietoken §5 en §7, ADR-0005, B-10, B-15).
 * Sinds #187 gedeeld door Gezinsplan en het Signaleringsplan (B-61: geen gekopieerde code tussen
 * apps). Het gedrag is ongewijzigd overgenomen uit apps/gezinsplan/src/license.ts; alleen de naam
 * van de app (`app`, zoals in de claim `apps`) en de toegang tot localStorage komen nu van de app.
 * De teksten (melding, alleen-lezenpaneel) blijven in elke app: ze noemen de naam van de app.
 *
 * Een app kent twee soorten gebruik:
 * - `gratis`: de lokale versie zonder aanmelding (B-10). Geen licentie nodig, geen melding.
 * - `organisatie`: aangemeld via de organisatie, met een licentiestate (active, grace, readonly).
 * Zolang aanmelden niet bestaat (#21), is het altijd `gratis`: niets in een app zet nu
 * `organisatie`. `useOrganisationLicense` is klaar voor wanneer aanmelden er is.
 *
 * Netwerk (ADR-0001): deze module verwijst zelf niet naar `fetch`. Het enige verzoek is
 * `fetchLicenseToken` van @binnenzak/license: POST naar de licentie-API, zonder body, met alleen
 * het SSO-token in Authorization. Waarom zo: @binnenzak/ui valt onder de controle `netwerkcode`
 * (ESLint, privacy-guard), en het verzoek staat zo op één plaats vast, voor elke app hetzelfde.
 */
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  createLicenseCache,
  createLicenseSession,
  fetchLicenseToken,
  type LicenseCache,
  type LicenseSession,
  type LicenseSnapshot,
  type LicenseStatus,
  type StorageLike,
} from '@binnenzak/license'

export type AppLicense =
  | { kind: 'gratis' }
  | {
      kind: 'organisatie'
      status: LicenseStatus
      updateNeeded: boolean
      /** De gecachete token wordt nog geverifieerd (enkele ms): geen melding, nog niet bewerken. */
      starting?: boolean
      /**
       * De toestelmodus die een geldige token oplegde (ADR-0007), of null. De app combineert die
       * met de build via `policyWithLicense` en wist meteen als het `shared` wordt.
       */
      deviceMode?: 'personal' | 'shared' | null
    }

export const GRATIS: AppLicense = Object.freeze({ kind: 'gratis' })

/** Standaard `gratis`: zonder aanmelding geldt de lokale versie (B-10). */
export const LicenseContext = createContext<AppLicense>(GRATIS)
export const useAppLicense = () => useContext(LicenseContext)

/**
 * Bewerken uit, openen en exporteren aan (B-15). Los van de alleen-lezenweergave voor een
 * bestand uit een nieuwere versie: die zet "Bewaren als bestand" uit, deze niet.
 */
export const isLicenseReadOnly = (license: AppLicense) =>
  license.kind === 'organisatie' && (license.starting === true || license.status.state === 'readonly')

export const toAppLicense = (snap: LicenseSnapshot, starting = false): AppLicense => ({
  kind: 'organisatie',
  status: snap.status,
  updateNeeded: snap.updateNeeded,
  starting,
  deviceMode: snap.deviceMode,
})

/** De modus die de licentie oplegt, of null (gratis, of nog geen geldige token). */
export const licenseDeviceMode = (license: AppLicense): 'personal' | 'shared' | null =>
  license.kind === 'organisatie' ? (license.deviceMode ?? null) : null

/** Hoogstens één vernieuwing per 12 uur terwijl de app open staat (spec §5.4). */
export const REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000

/**
 * Gestuurd door elke app die de gegevens van dit toestel wist: "Alles wissen" (Gezinsplan:
 * usePlanStore.wipe), "Opnieuw beginnen" en het wissen in de modus `shared` (Signaleringsplan).
 */
export const WIPED_EVENT = 'binnenzak:gewist'

/** Stuurt WIPED_EVENT. Vóór het wissen zelf: zo kan geen vernieuwing de token nog terugzetten. */
export function announceWiped(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(WIPED_EVENT))
}

/*
 * Eén luisteraar per pagina, niet één per sessie. Waarom: een luisteraar per sessie zonder
 * opruimfunctie bleef na het afbreken van de app (of na de dubbele start in StrictMode) de oude
 * cache vasthouden, en stapelde zich op bij elke nieuwe sessie.
 * Waarom de vlag `wipedInThisTab`: na een wissing mag ook een sessie die later in hetzelfde
 * tabblad start (bv. na "Opnieuw beginnen", vóór het plan open is) de token niet meer in
 * localStorage zetten, tot het tabblad sluit (ADR-0001, ADR-0007).
 */
const wipeTargets = new Set<LicenseCache>()
let wipedInThisTab = false

function onWiped() {
  wipedInThisTab = true
  for (const cache of wipeTargets) {
    cache.clear()
    cache.toMemoryOnly()
  }
}

// Bij het laden van de module en niet pas bij de eerste sessie: ook een wissing vóór er een
// sessie is (bv. "Opnieuw beginnen" op het ontgrendelscherm) moet de vlag zetten.
if (typeof window !== 'undefined') window.addEventListener(WIPED_EVENT, onWiped)

/** Volgt WIPED_EVENT voor deze cache. Geeft de opruimfunctie terug. */
function watchWipe(cache: LicenseCache): () => void {
  wipeTargets.add(cache)
  return () => {
    wipeTargets.delete(cache)
  }
}

export interface OrganisationLicenseOptions {
  /** Het toegangstoken voor onze API, uit de aanmelding. */
  getSsoToken: () => Promise<string>
  /**
   * Modus `shared` (ADR-0007): de token blijft alleen in het geheugen. Wordt dit later `true`,
   * dan gaat de lopende sessie meteen naar het geheugen; terug naar `false` kan niet.
   */
  shared: boolean
  /** `oid` en `tid` uit de aanmelding (spec §3.4). */
  expected?: { sub?: string; tid?: string }
  /** Voor tests. */
  session?: LicenseSession
}

/** Wat elke app zelf meegeeft. */
export interface AppLicenseTarget {
  /** De naam van de app zoals in de claim `apps` (bv. `gezinsplan`, `signaleringsplan`). */
  app: string
  /** localStorage van de app, of null/NO_STORAGE als die niet bruikbaar is. */
  getLocalStorage: () => StorageLike | null
}

export type AppLicenseSessionOptions = Omit<OrganisationLicenseOptions, 'session'> & AppLicenseTarget

/**
 * Een sessie van createAppLicenseSession. `watchWipe` volgt WIPED_EVENT en geeft de opruimfunctie
 * terug; de sessie volgt het al vanaf het maken, opnieuw aanroepen is veilig.
 */
export interface AppLicenseSession extends LicenseSession {
  watchWipe(): () => void
}

/** Maakt een sessie met de echte cache en de echte API. */
export function createAppLicenseSession({ app, getLocalStorage, getSsoToken, shared, expected }: AppLicenseSessionOptions): AppLicenseSession {
  const memoryOnly = shared || wipedInThisTab
  if (memoryOnly) {
    // Een restant van een vorige sessie hoort hier niet; de start in `shared` (of de wissing)
    // wist al alles, dit is een tweede slot.
    createLicenseCache(getLocalStorage()).clear()
  }
  const cache = createLicenseCache(memoryOnly ? null : getLocalStorage())
  // Na een wissing mag een latere vernieuwing de token (met pseudonieme sub/tid) niet opnieuw
  // in localStorage zetten: vanaf dan alleen nog in het geheugen, tot het tabblad sluit (ADR-0001).
  // Meteen bij het maken, en niet pas in een effect: zo is ook een sessie buiten de hook gedekt.
  watchWipe(cache)
  const session = createLicenseSession({
    app,
    cache,
    // Bewust zonder app-naam, plan-ID of andere parameter: het verzoek is voor elke app identiek,
    // zodat de API niet kan zien welke app het vraagt en niets per app kan tellen (B-60, B-11).
    fetchToken: () => fetchLicenseToken({ getSsoToken }),
    expected,
  })
  return { ...session, watchWipe: () => watchWipe(cache) }
}

const hasWatchWipe = (session: LicenseSession): session is AppLicenseSession =>
  typeof (session as Partial<AppLicenseSession>).watchWipe === 'function'

/**
 * Start een licentiesessie en houdt ze bij: bij de start uit de cache, daarna een vernieuwing,
 * elke 12 uur opnieuw, en bij `online` als de vorige poging mislukte (spec §5.3, §5.4).
 * Tot de start klaar is: `starting`, zodat er geen melding "alleen lezen" opflitst.
 * Het resultaat draagt `deviceMode` mee: de app zet het tabblad meteen in `shared` en wist, als
 * de token dat oplegt (spec §9). Geef voor `shared` de modus van de huidige policy door.
 */
export function useOrganisationLicense(options: OrganisationLicenseOptions & AppLicenseTarget): AppLicense {
  const { session: injected, getSsoToken, shared, expected, app, getLocalStorage } = options
  const [session] = useState(() => injected ?? createAppLicenseSession({ app, getLocalStorage, getSsoToken, shared, expected }))
  const snap = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot)
  const [started, setStarted] = useState(false)

  // De cache volgt WIPED_EVENT zolang de app de sessie gebruikt; bij het afbreken laat de module
  // ze los. Een opnieuw gestart effect (StrictMode) zet ze terug.
  useEffect(() => (hasWatchWipe(session) ? session.watchWipe() : undefined), [session])

  // Waarom een effect en niet alleen de keuze bij het maken van de sessie: de modus kan na de
  // start strenger worden (ADR-0007). De sessie volgt dan meteen, en een token met `shared`
  // zet ze zelf al in het geheugen.
  useEffect(() => {
    if (shared) session.restrictToMemory()
  }, [session, shared])

  useEffect(() => {
    let alive = true
    void session.start().then(() => {
      if (!alive) return
      setStarted(true)
      void session.refresh()
    })
    return () => {
      alive = false
    }
  }, [session])

  useEffect(() => {
    if (!started) return
    const timer = setInterval(() => void session.refresh(), REFRESH_INTERVAL_MS)
    const onOnline = () => {
      if (session.snapshot().refreshFailed) void session.refresh()
    }
    window.addEventListener('online', onOnline)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', onOnline)
    }
  }, [session, started])

  return useMemo(() => toAppLicense(snap, !started), [snap, started])
}
