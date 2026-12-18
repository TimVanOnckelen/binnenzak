/*
 * Licentie in het Signaleringsplan (#187, spec licentietoken §5 en §7, ADR-0005, B-10, B-15, B-60).
 *
 * De koppeling (sessie, vernieuwen, sessieregel, wissen) is dezelfde als in Gezinsplan en staat in
 * @binnenzak/ui (B-61). Hier staan alleen de naam van de app in de claim `apps` en de teksten.
 * Eén bundel (B-60): een licentie geeft toegang tot alle apps; een organisatie zonder
 * `signaleringsplan` in `apps` krijgt hier `readonly` met reden `app-niet-in-licentie`, en kan
 * plannen nog altijd openen, afdrukken en exporteren (B-15).
 *
 * Zolang aanmelden (#21) niet bestaat, zet niets in de app `organisatie`: de licentie is dan altijd
 * `gratis` (B-10) en er gaat geen enkel verzoek naar de licentie-API.
 */
import { getLocalStorage } from '@binnenzak/core'
import {
  createAppLicenseSession as createSharedAppLicenseSession,
  useOrganisationLicense as useSharedOrganisationLicense,
  type AppLicense,
  type NoticeInput,
  type OrganisationLicenseOptions,
} from '@binnenzak/ui'
import type { LicenseSession } from '@binnenzak/license'
import { formatDate, t } from './i18n'
import { APP_ID } from './format/signaleringsplan'

export {
  GRATIS,
  LicenseContext,
  REFRESH_INTERVAL_MS,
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
 * de tekst (spec §7): een melding kan op een gedeeld of geprojecteerd scherm staan, bv. tijdens
 * een presentatie van het plan.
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

/** Maakt een sessie met de echte cache en de echte API, voor het Signaleringsplan. */
export function createAppLicenseSession(options: Omit<OrganisationLicenseOptions, 'session'>): LicenseSession {
  return createSharedAppLicenseSession({ ...options, app: APP_ID, getLocalStorage })
}

/** Zie useOrganisationLicense in @binnenzak/ui; geef voor `shared` de modus van de huidige policy door. */
export function useOrganisationLicense(options: OrganisationLicenseOptions): AppLicense {
  return useSharedOrganisationLicense({ ...options, app: APP_ID, getLocalStorage })
}
