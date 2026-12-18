/*
 * Licentie in Gezinsplan (#19, spec licentietoken §5 en §7, ADR-0005, B-10, B-15).
 *
 * Sinds #187 staat de koppeling (sessie, vernieuwen, sessieregel, wissen) in @binnenzak/ui, gedeeld
 * met het Signaleringsplan (B-61). Hier blijven de naam van de app en de teksten, want die noemen
 * Gezinsplan. Zolang aanmelden niet bestaat (#21), is het altijd `gratis`.
 */
import {
  createAppLicenseSession as createSharedAppLicenseSession,
  useOrganisationLicense as useSharedOrganisationLicense,
  type AppLicense,
  type OrganisationLicenseOptions,
} from '@binnenzak/ui'
import type { LicenseSession } from '@binnenzak/license'
import { formatDate, t } from './i18n'
import { APP_ID } from './format/gezinsplan'
import { getLocalStorage } from './usePlanStore'
import type { NoticeInput } from './components/useNotice'

export {
  GRATIS,
  LicenseContext,
  REFRESH_INTERVAL_MS,
  WIPED_EVENT,
  isLicenseReadOnly,
  licenseDeviceMode,
  toAppLicense,
  useAppLicense,
  type AppLicense,
  type OrganisationLicenseOptions,
} from '@binnenzak/ui'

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

/** Maakt een sessie met de echte cache en de echte API, voor Gezinsplan. */
export function createAppLicenseSession(options: Omit<OrganisationLicenseOptions, 'session'>): LicenseSession {
  return createSharedAppLicenseSession({ ...options, app: APP_ID, getLocalStorage })
}

/** Zie useOrganisationLicense in @binnenzak/ui; geef voor `shared` de modus van de huidige policy door. */
export function useOrganisationLicense(options: OrganisationLicenseOptions): AppLicense {
  return useSharedOrganisationLicense({ ...options, app: APP_ID, getLocalStorage })
}
