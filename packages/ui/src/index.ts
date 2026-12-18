// @binnenzak/ui: gedeeld design system (#14, architectuur §5.1).
// Stijlen: importeer `@binnenzak/ui/styles.css` één keer in de app (tokens, lettertype, componenten).
export { Button, type ButtonProps, type ButtonVariant } from './Button'
export { ConfirmDialog, type ConfirmDialogProps, type ConfirmDialogTexts } from './ConfirmDialog'
export { Checkbox, type CheckboxProps } from './Checkbox'
export { AppIcon } from './AppIcon'
export { JasIllustration } from './JasIllustration'
export { AppHeader, AppHeaderFill, BinnenzakLogo } from './AppHeader'
export { noticeTextId } from './noticeTextId'
export { NoticeBar, type NoticeBarAction, type NoticeTone } from './NoticeBar'
export { StorageBadge, type StorageBadgeState } from './StorageBadgeView'
export { TextField, type TextFieldProps } from './TextField'
export { TierSummaryView, type TierSummaryStatus, type TierSummaryTexts } from './TierSummaryView'
export { fontEmbedCSS, FONT_FAMILY } from './fontEmbed'
export { createI18n, DEFAULT_LOCALE, type I18n, type I18nMessages, type I18nParams } from './i18n'
// Ontgrendelen, versleutelen en het gedeelde toestel, verhuisd uit Gezinsplan (#172). Zoals
// TierSummaryView: alle teksten komen van de app (props), het pakket heeft geen eigen zinnen.
export { UnlockScreenView, type UnlockScreenTexts, type UnlockScreenViewProps } from './UnlockScreenView'
export {
  PassphraseDialogView,
  type PassphraseDialogTexts,
  type PassphraseDialogViewProps,
  type PassphraseRequest,
} from './PassphraseDialogView'
export { PasskeySettingsView, type PasskeyActions, type PasskeySettingsTexts, type PasskeySettingsViewProps } from './PasskeySettingsView'
export { IdleWarning, type IdleWarningTexts } from './IdleWarning'
export { SessionEndedView, type SessionEndedTexts } from './SessionEndedView'
export { SharedDeviceBadgeView, type SharedDeviceBadgeTexts } from './SharedDeviceBadgeView'
export * from './sessie'
// Back-upherinnering, verhuisd uit Gezinsplan (#174); de logica staat in @binnenzak/core.
export { useBackupReminder, type BackupReminderOptions } from './useBackupReminder'
// Meldingen met live-regio's, verhuisd uit Gezinsplan (#174). De zonetekst komt van de app (regionLabel).
export { Notice, NoticeProvider, NoticeSlot } from './NoticeProvider'
export {
  NoticeContext,
  NoticeHostContext,
  useNotice,
  type NoticeAction,
  type NoticeApi,
  type NoticeHost,
  type NoticeInput,
} from './useNotice'
// Presentatiekader, verhuisd uit Gezinsplan (#174).
export { PresentationFrame, type PresentationFrameProps, type PresentationFrameTexts } from './PresentationFrame'
// Startscherm, verhuisd uit Gezinsplan (#174); alle teksten komen van de app.
export { StartScreenView, type StartScreenTexts, type StartScreenViewProps } from './StartScreenView'
// Kader van de infodialoog en de opslagtabel, verhuisd uit Gezinsplan (#174).
export {
  InfoDialogFrame,
  StorageTable,
  type InfoDialogFrameProps,
  type StorageRow,
  type StorageTableTexts,
} from './InfoDialogFrame'
// Opmerkingen en geschiedenis, verhuisd uit Gezinsplan (#178, B-61); alle teksten komen van de app.
export {
  COMMENT_MAX,
  CommentsPanelView,
  type CommentsPanelTexts,
  type CommentsPanelViewProps,
  type PanelComment,
  type PanelHistoryEntry,
} from './CommentsPanelView'
