import { t, formatTime } from '../i18n'

// Gedeelde teksten (de tekst zelf staat in i18n/nl-BE.json, B-07) voor meldingen, als functies, zodat ze bij het renderen opgelost worden en een taalwissel zonder herladen werkt (#83).

export const textImageTooLarge = () => t('melding.imageTooLarge')

// Bestanden openen en bewaren (#11). Nooit een bestandsnaam of inhoud in een melding.
export const textSaveFileFailed = () => t('melding.saveFileFailed')
export const textFileConflict = () => t('melding.fileConflict')
export const textFileGone = () => t('melding.fileGone')
export const textFileNoPermission = () => t('melding.fileNoPermission')
export const textSaveAsNew = () => t('melding.saveAsNew')
export const textOpenFailed = () => t('melding.openFailed')
// Een kopie in de back-ups (#11). Bewust bij elke start opnieuw getoond, tot de gebruiker ze
// verwijdert: anders blijft een kopie van persoonsgegevens onzichtbaar op het toestel staan.
export const textRecovered = () => t('melding.recovered')
export const textRecoveredOld = () => t('melding.recoveredOld')
export const textRecoveredSaved = () => t('melding.recoveredSaved')
export const textRecoveredMore = (n: number) => t('melding.recoveredMore', { n })
export const textRecoveredSave = () => t('melding.recoveredSave')
export const textRecoveredDelete = () => t('melding.recoveredDelete')
export const textRecoveredDeleteConfirm = () => t('melding.recoveredDeleteConfirm')
export const textRecoveredDeleteFailed = () => t('melding.recoveredDeleteFailed')

// StorageBadge (#11).
export const textBadgeDevice = () => t('melding.badgeDevice')
export const textBadgeNotSaved = () => t('melding.badgeNotSaved')
export const textBadgeFailed = () => t('melding.badgeFailed')
export const textBadgeOff = () => t('melding.badgeOff')
export const textBadgeSavedAt = (d: Date) => t('melding.badgeSavedAt', { tijd: formatTime(d) })
export const textBadgeFile = (name: string) => t('melding.badgeFile', { naam: name })

// Modus "gedeeld toestel" (#13, ADR-0007). Opgelegd door de organisatie; de gebruiker kan hem niet uitzetten.
export const textSharedBadge = () => t('melding.sharedBadge')
export const textSharedExplain = (idleMinutes: number) => t('melding.sharedExplain', { duur: t('melding.minuten', { n: idleMinutes }) })
export const textBadgeTabOnly = () => t('melding.badgeTabOnly')
export const textBadgeSharedStatus = () => t('melding.badgeSharedStatus')
export const textSharedLogout = () => t('melding.sharedLogout')
export const textSharedLogoutConfirm = () => t('melding.sharedLogoutConfirm')
export const textSharedLogoutConfirmUnsaved = () => t('melding.sharedLogoutConfirmUnsaved')
export const textSharedWipeIncomplete = () => t('melding.sharedWipeIncomplete')
export const textSharedLegalNote = () => t('melding.sharedLegalNote')
export const textSessionEndedTitle = () => t('melding.sessionEndedTitle')
export const textSessionEnded = () => t('melding.sessionEnded')
export const textSessionEndedTab = () => t('melding.sessionEndedTab')
export const textSessionEndedShared = () => t('melding.sessionEndedShared')
export const textSessionRestart = () => t('melding.sessionRestart')
export const textSessionEnding = () => t('melding.sessionEnding')
export const textIdleTitle = () => t('melding.idleTitle')
// Geen aftellende seconden: de tekst wordt één keer gezet en zou anders een verkeerde resterende tijd tonen (WCAG 2.2.1).
// De waarschuwing komt hoogstens 60 s vooraf (warningLeadMs), dus "binnen een minuut" klopt altijd.
export const textIdleWarning = () => t('melding.idleWarning')
export const textIdleContinue = () => t('melding.idleContinue')

// Back-upherinnering in de gratis lokale versie (#17, B-03).
export const textBackupReminder = () => t('melding.backupReminder')
export const textBackupReminderAction = () => t('melding.backupReminderAction')
