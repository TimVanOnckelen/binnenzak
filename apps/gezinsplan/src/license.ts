/*
 * Licentie in Gezinsplan (#19, spec licentietoken §5 en §7, ADR-0005, B-10, B-15).
 *
 * De app kent twee soorten gebruik:
 * - `gratis`: de lokale versie zonder aanmelding (B-10). Geen licentie nodig, geen melding.
 * - `organisatie`: aangemeld via de organisatie, met een licentiestate (active, grace, readonly).
 * Zolang aanmelden niet bestaat (apart issue), is het altijd `gratis`: niets in de app zet nu
 * `organisatie`. `useOrganisationLicense` is klaar voor wanneer aanmelden er is.
 */
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  createLicenseCache,
  createLicenseSession,
  fetchLicenseToken,
  type LicenseSession,
  type LicenseSnapshot,
  type LicenseStatus,
} from '@binnenzak/license'
import { formatDate, t } from './i18n'
import { APP_ID } from './format/gezinsplan'
import { getLocalStorage } from './usePlanStore'
import type { NoticeInput } from './components/useNotice'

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

/** De tekst voor het alleen-lezenpaneel, of null als bewerken mag. */
export function licenseReadOnlyText(license: AppLicense): string | null {
  if (license.kind !== 'organisatie' || license.status.state !== 'readonly') return null
  return license.status.reason === 'app-niet-in-licentie' ? t('licentie.nietInLicentie') : t('licentie.alleenLezen')
}

/**
 * De ene licentiemelding (id `licentie`), of null. Nooit een tenant-ID, gebruikers-ID of tier in
 * de tekst (spec §7): een melding kan op een gedeeld of geprojecteerd scherm staan.
 * Volgorde: eerst "herladen", want een update lost de andere meldingen meestal op.
 */
export function licenseNotice(license: AppLicense): NoticeInput | null {
  if (license.kind !== 'organisatie' || license.starting) return null
  if (license.updateNeeded) return { id: 'licentie', tone: 'info', text: t('licentie.herladen') }
  const { status } = license
  if (status.state === 'readonly') return { id: 'licentie', tone: 'info', text: licenseReadOnlyText(license)! }
  if (status.state === 'grace' && status.claims) {
    return { id: 'licentie', tone: 'warning', text: t('licentie.gratie', { datum: formatDate(status.claims.graceUntil * 1000) }) }
  }
  return null
}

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

/** Gestuurd door usePlanStore.wipe: alles op dit toestel is gewist. */
export const WIPED_EVENT = 'binnenzak:gewist'

/** Maakt een sessie met de echte cache en de echte API. */
export function createAppLicenseSession({ getSsoToken, shared, expected }: Omit<OrganisationLicenseOptions, 'session'>): LicenseSession {
  if (shared) {
    // Een restant van een vorige sessie hoort hier niet; de start in `shared` wist al alles,
    // dit is een tweede slot.
    createLicenseCache(getLocalStorage()).clear()
  }
  const cache = createLicenseCache(shared ? null : getLocalStorage())
  // Na "Alles wissen" mag een latere vernieuwing de token (met pseudonieme sub/tid) niet opnieuw
  // in localStorage zetten: vanaf dan alleen nog in het geheugen, tot het tabblad sluit (ADR-0001).
  if (typeof window !== 'undefined') {
    window.addEventListener(WIPED_EVENT, () => {
      cache.clear()
      cache.toMemoryOnly()
    })
  }
  return createLicenseSession({
    app: APP_ID,
    cache,
    fetchToken: () => fetchLicenseToken({ fetch: (...args) => window.fetch(...args), getSsoToken }),
    expected,
  })
}

/**
 * Start een licentiesessie en houdt ze bij: bij de start uit de cache, daarna een vernieuwing,
 * elke 12 uur opnieuw, en bij `online` als de vorige poging mislukte (spec §5.3, §5.4).
 * Tot de start klaar is: `starting`, zodat er geen melding "alleen lezen" opflitst.
 * Het resultaat draagt `deviceMode` mee: de app (App.tsx) zet het tabblad meteen in `shared`
 * en wist, als de token dat oplegt (spec §9). Geef voor `shared` de modus van de huidige
 * policy door (`useDeviceSession().policy.mode === 'shared'`).
 */
export function useOrganisationLicense(options: OrganisationLicenseOptions): AppLicense {
  const { session: injected, getSsoToken, shared, expected } = options
  const [session] = useState(() => injected ?? createAppLicenseSession({ getSsoToken, shared, expected }))
  const snap = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot)
  const [started, setStarted] = useState(false)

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
