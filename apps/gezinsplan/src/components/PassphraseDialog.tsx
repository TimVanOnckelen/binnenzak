/*
 * Dialoog voor de wachtwoordzin van een los bestand (#12, laag 3, spec versleuteling.md §4).
 *
 * De dialoog zelf staat sinds #172 in @binnenzak/ui (PassphraseDialogView), met de uitleg over de
 * zin in het geheugen, de wachtwoordmanager in de modus `shared` en de toegankelijkheid. Hier geeft
 * Gezinsplan zijn teksten en de tekst per foutcode mee.
 */
import { PassphraseDialogView, type PassphraseDialogViewProps } from '@binnenzak/ui'
import { cryptoErrorText } from '../format/gezinsplan'
import {
  textPassphraseCancel,
  textPassphraseEncrypt,
  textPassphraseEncrypting,
  textPassphraseExportIntro,
  textPassphraseExportTitle,
  textPassphraseHint,
  textPassphraseLabel,
  textPassphraseNoRecovery,
  textPassphraseOpen,
  textPassphraseOpenIntro,
  textPassphraseOpenTitle,
  textPassphraseOpening,
  textPassphraseReady,
  textPassphraseReopened,
  textPassphraseRepeatLabel,
  textPassphraseSave,
  textPassphraseSavePlain,
  textPassphraseShow,
} from './texts'

export type { PassphraseRequest } from '@binnenzak/ui'

export type PassphraseDialogProps = Omit<PassphraseDialogViewProps, 'texts' | 'errorText'>

export function PassphraseDialog(props: PassphraseDialogProps) {
  return (
    <PassphraseDialogView
      {...props}
      texts={{
        exportTitle: textPassphraseExportTitle(),
        openTitle: textPassphraseOpenTitle(),
        reopened: textPassphraseReopened(),
        exportIntro: textPassphraseExportIntro(),
        openIntro: textPassphraseOpenIntro(),
        noRecovery: textPassphraseNoRecovery(),
        label: textPassphraseLabel(),
        repeatLabel: textPassphraseRepeatLabel(),
        hint: textPassphraseHint(),
        show: textPassphraseShow(),
        encrypting: textPassphraseEncrypting(),
        opening: textPassphraseOpening(),
        ready: textPassphraseReady(),
        save: textPassphraseSave(),
        encrypt: textPassphraseEncrypt(),
        open: textPassphraseOpen(),
        savePlain: textPassphraseSavePlain(),
        cancel: textPassphraseCancel(),
      }}
      errorText={cryptoErrorText}
    />
  )
}
