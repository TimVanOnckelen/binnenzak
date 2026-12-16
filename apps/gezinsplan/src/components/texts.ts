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
export const textBackupTrimmed = () => t('melding.backupTrimmed')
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

// Versleuteling met een wachtwoordzin (#12, spec docs/specs/versleuteling.md §4).
export const textExportEncrypted = () => t('versleuteling.exportEncrypted')
export const textPassphraseExportTitle = () => t('versleuteling.passphraseExportTitle')
export const textPassphraseExportIntro = () => t('versleuteling.passphraseExportIntro')
/** Verplichte waarschuwing van §4.1, letterlijk. */
export const textPassphraseNoRecovery = () => t('versleuteling.passphraseNoRecovery')
export const textPassphraseHint = () => t('versleuteling.passphraseHint')
export const textPassphraseLabel = () => t('versleuteling.passphraseLabel')
export const textPassphraseRepeatLabel = () => t('versleuteling.passphraseRepeatLabel')
export const textPassphraseShow = () => t('versleuteling.passphraseShow')
export const textPassphraseEncrypt = () => t('versleuteling.passphraseEncrypt')
export const textPassphraseEncrypting = () => t('versleuteling.passphraseEncrypting')
export const textPassphraseReady = () => t('versleuteling.passphraseReady')
export const textPassphraseSave = () => t('versleuteling.passphraseSave')
export const textPassphraseCancel = () => t('versleuteling.passphraseCancel')
export const textPassphraseSavePlain = () => t('versleuteling.passphraseSavePlain')
export const textPassphraseReopened = () => t('versleuteling.passphraseReopened')
export const textPassphraseSavePlainConfirm = () => t('versleuteling.passphraseSavePlainConfirm')
export const textPassphraseOpenTitle = () => t('versleuteling.passphraseOpenTitle')
export const textPassphraseOpenIntro = () => t('versleuteling.passphraseOpenIntro')
export const textPassphraseOpen = () => t('versleuteling.passphraseOpen')
export const textPassphraseOpening = () => t('versleuteling.passphraseOpening')
export const textEncryptedSaved = () => t('versleuteling.encryptedSaved')
export const textEncryptedSavedDownloads = () => t('versleuteling.encryptedSavedDownloads')

// Ontgrendelen met een passkey (#12, laag 2, spec versleuteling.md §3.3 en §3.4).
export const textPasskeyMenu = () => t('versleuteling.passkeyMenu')
export const textUnlockTitle = () => t('versleuteling.unlockTitle')
export const textUnlockIntro = () => t('versleuteling.unlockIntro')
export const textUnlockButton = () => t('versleuteling.unlockButton')
export const textUnlockBusy = () => t('versleuteling.unlockBusy')
export const textUnlockLost = () => t('versleuteling.unlockLost')
export const textUnlockLostIntro = () => t('versleuteling.unlockLostIntro')
export const textUnlockStartOver = () => t('versleuteling.unlockStartOver')
export const textUnlockStartOverConfirm = () => t('versleuteling.unlockStartOverConfirm')
export const textUnlockStartOverFailed = () => t('versleuteling.unlockStartOverFailed')
export const textPasskeyTitle = () => t('versleuteling.passkeyTitle')
export const textPasskeyExplain = () => t('versleuteling.passkeyExplain')
/** Verplichte melding van §3.3 stap 1. */
export const textPasskeyNoRecovery = () => t('versleuteling.passkeyNoRecovery')
export const textPasskeyBackup = () => t('versleuteling.passkeyBackup')
export const textPasskeyTwice = () => t('versleuteling.passkeyTwice')
export const textPasskeyEnable = () => t('versleuteling.passkeyEnable')
export const textPasskeyConfirmAgain = () => t('versleuteling.passkeyConfirmAgain')
export const textPasskeyConfirmAgainIntro = () => t('versleuteling.passkeyConfirmAgainIntro')
export const textPasskeyBusy = () => t('versleuteling.passkeyBusy')
export const textPasskeyOn = () => t('versleuteling.passkeyOn')
export const textPasskeyDisable = () => t('versleuteling.passkeyDisable')
export const textPasskeyDisableConfirm = () => t('versleuteling.passkeyDisableConfirm')
export const textPasskeyDisabledNote = () => t('versleuteling.passkeyDisabledNote')
export const textPasskeyOrphan = () => t('versleuteling.passkeyOrphan')
export const textPasskeyClose = () => t('versleuteling.passkeyClose')
export const textPasskeyEnabledNotice = () => t('versleuteling.passkeyEnabledNotice')
export const textPasskeyDisabledNotice = () => t('versleuteling.passkeyDisabledNotice')
