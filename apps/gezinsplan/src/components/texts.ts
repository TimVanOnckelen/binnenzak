import { t, formatTime } from '../i18n'

// Gedeelde teksten (de tekst zelf staat in i18n/nl-BE.json, B-07) voor meldingen, als constanten zodat ze later makkelijk naar i18n verhuizen.

export const TEXT_IMAGE_TOO_LARGE = t('melding.imageTooLarge')

// Bestanden openen en bewaren (#11). Nooit een bestandsnaam of inhoud in een melding.
export const TEXT_SAVE_FILE_FAILED = t('melding.saveFileFailed')
export const TEXT_FILE_CONFLICT = t('melding.fileConflict')
export const TEXT_FILE_GONE = t('melding.fileGone')
export const TEXT_FILE_NO_PERMISSION = t('melding.fileNoPermission')
export const TEXT_SAVE_AS_NEW = t('melding.saveAsNew')
export const TEXT_OPEN_FAILED = t('melding.openFailed')
// Een kopie in de back-ups (#11). Bewust bij elke start opnieuw getoond, tot de gebruiker ze
// verwijdert: anders blijft een kopie van persoonsgegevens onzichtbaar op het toestel staan.
export const TEXT_RECOVERED = t('melding.recovered')
export const TEXT_RECOVERED_OLD = t('melding.recoveredOld')
export const TEXT_RECOVERED_SAVED = t('melding.recoveredSaved')
export const textRecoveredMore = (n: number) => t('melding.recoveredMore', { n })
export const TEXT_RECOVERED_SAVE = t('melding.recoveredSave')
export const TEXT_RECOVERED_DELETE = t('melding.recoveredDelete')
export const TEXT_RECOVERED_DELETE_CONFIRM = t('melding.recoveredDeleteConfirm')
export const TEXT_RECOVERED_DELETE_FAILED = t('melding.recoveredDeleteFailed')

// StorageBadge (#11).
export const TEXT_BADGE_DEVICE = t('melding.badgeDevice')
export const TEXT_BADGE_NOT_SAVED = t('melding.badgeNotSaved')
export const TEXT_BADGE_FAILED = t('melding.badgeFailed')
export const TEXT_BADGE_OFF = t('melding.badgeOff')
export const textBadgeSavedAt = (d: Date) => t('melding.badgeSavedAt', { tijd: formatTime(d) })
export const textBadgeFile = (name: string) => t('melding.badgeFile', { naam: name })

// Modus "gedeeld toestel" (#13, ADR-0007). Opgelegd door de organisatie; de gebruiker kan hem niet uitzetten.
export const TEXT_SHARED_BADGE = t('melding.sharedBadge')
export const textSharedExplain = (idleMinutes: number) => t('melding.sharedExplain', { duur: t('melding.minuten', { n: idleMinutes }) })
export const TEXT_BADGE_TAB_ONLY = t('melding.badgeTabOnly')
export const TEXT_BADGE_SHARED_STATUS = t('melding.badgeSharedStatus')
export const TEXT_SHARED_LOGOUT = t('melding.sharedLogout')
export const TEXT_SHARED_LOGOUT_CONFIRM = t('melding.sharedLogoutConfirm')
export const TEXT_SHARED_LOGOUT_CONFIRM_UNSAVED = t('melding.sharedLogoutConfirmUnsaved')
export const TEXT_SHARED_WIPE_INCOMPLETE = t('melding.sharedWipeIncomplete')
export const TEXT_SHARED_LEGAL_NOTE = t('melding.sharedLegalNote')
export const TEXT_SESSION_ENDED_TITLE = t('melding.sessionEndedTitle')
export const TEXT_SESSION_ENDED = t('melding.sessionEnded')
export const TEXT_SESSION_ENDED_TAB = t('melding.sessionEndedTab')
export const TEXT_SESSION_RESTART = t('melding.sessionRestart')
export const TEXT_SESSION_ENDING = t('melding.sessionEnding')
export const TEXT_IDLE_TITLE = t('melding.idleTitle')
// Geen aftellende seconden: de tekst wordt één keer gezet en zou anders een verkeerde resterende tijd tonen (WCAG 2.2.1).
// De waarschuwing komt hoogstens 60 s vooraf (warningLeadMs), dus "binnen een minuut" klopt altijd.
export const textIdleWarning = () => t('melding.idleWarning')
export const TEXT_IDLE_CONTINUE = t('melding.idleContinue')

// Back-upherinnering in de gratis lokale versie (#17, B-03).
export const TEXT_BACKUP_REMINDER = t('melding.backupReminder')
export const TEXT_BACKUP_REMINDER_ACTION = t('melding.backupReminderAction')
