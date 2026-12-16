/*
 * Ontgrendelen met een passkey aan- of uitzetten (#12, laag 2, spec versleuteling.md §3.3, §3.4).
 *
 * Het scherm zelf staat sinds #172 in @binnenzak/ui (PasskeySettingsView). Hier geeft Gezinsplan
 * zijn teksten, de tekst per foutcode en de log mee (alleen de code, nooit iets van de passkey).
 */
import { PasskeySettingsView, type PasskeySettingsViewProps } from '@binnenzak/ui'
import { cryptoErrorText } from '../format/gezinsplan'
import { logErrorCode } from '../diagnose'
import {
  textPasskeyBackup,
  textPasskeyBusy,
  textPasskeyClose,
  textPasskeyConfirmAgain,
  textPasskeyConfirmAgainIntro,
  textPasskeyDisable,
  textPasskeyDisableConfirm,
  textPasskeyDisabledNote,
  textPasskeyEnable,
  textPasskeyExplain,
  textPasskeyNoRecovery,
  textPasskeyOn,
  textPasskeyOrphan,
  textPasskeyTitle,
  textPasskeyTwice,
} from './texts'

/** Wat de instellingen van de app nodig hebben (keyring.ts), injecteerbaar voor tests. */
export type { PasskeyActions } from '@binnenzak/ui'

export type PasskeySettingsProps = Omit<PasskeySettingsViewProps, 'texts' | 'errorText' | 'onErrorCode'>

export function PasskeySettings(props: PasskeySettingsProps) {
  return (
    <PasskeySettingsView
      {...props}
      texts={{
        title: textPasskeyTitle(),
        explain: textPasskeyExplain(),
        on: textPasskeyOn(),
        disabledNote: textPasskeyDisabledNote(),
        orphan: textPasskeyOrphan(),
        noRecovery: textPasskeyNoRecovery(),
        twice: textPasskeyTwice(),
        confirmAgainIntro: textPasskeyConfirmAgainIntro(),
        busy: textPasskeyBusy(),
        backup: textPasskeyBackup(),
        enable: textPasskeyEnable(),
        confirmAgain: textPasskeyConfirmAgain(),
        disable: textPasskeyDisable(),
        disableConfirm: textPasskeyDisableConfirm(),
        close: textPasskeyClose(),
      }}
      errorText={cryptoErrorText}
      onErrorCode={(code) => logErrorCode('Passkey mislukt', code)}
    />
  )
}
