// Sessiehooks, verhuisd uit Gezinsplan (#172). Zonder teksten: de app geeft wat ze toont.
export { useSessionEndedBroadcast, useSharedModeBroadcast } from './useSessionBroadcast'
export { useLicenseSharedEscalation, type LicenseSharedEscalationOptions } from './useLicenseSharedEscalation'
export { useIdleWipe } from './useIdleWipe'
export { useSharedLifecycle, type SharedLifecycleOptions } from './useSharedLifecycle'
export { useRecentPlans, type RecentPlans, type RecentPlansOptions } from './useRecentPlans'
// De licentiekoppeling van een app, verhuisd uit Gezinsplan (#187). Teksten blijven in de app.
export {
  GRATIS,
  LicenseContext,
  REFRESH_INTERVAL_MS,
  WIPED_EVENT,
  announceWiped,
  createAppLicenseSession,
  isLicenseReadOnly,
  licenseDeviceMode,
  toAppLicense,
  useAppLicense,
  useOrganisationLicense,
  type AppLicense,
  type AppLicenseSession,
  type AppLicenseSessionOptions,
  type AppLicenseTarget,
  type OrganisationLicenseOptions,
} from './useOrganisationLicense'
