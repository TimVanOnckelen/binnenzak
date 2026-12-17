/*
 * Ontgrendelscherm (#12, toestand `vergrendeld` van spec versleuteling.md §3.3).
 *
 * Het scherm zelf staat sinds #172 in @binnenzak/ui (UnlockScreenView). Hier geeft Gezinsplan zijn
 * teksten, de tekst per foutcode en de log mee (alleen de code, nooit iets van de passkey, ADR-0001).
 */
import { UnlockScreenView } from '@binnenzak/ui'
import { cryptoErrorText } from '../format/gezinsplan'
import { logErrorCode } from '../diagnose'
import {
  textUnlockBusy,
  textUnlockButton,
  textUnlockIntro,
  textUnlockLost,
  textUnlockLostIntro,
  textUnlockStartOver,
  textUnlockStartOverConfirm,
  textUnlockStartOverFailed,
  textUnlockTitle,
} from './texts'

export interface UnlockScreenProps {
  onUnlock: () => Promise<void>
  onStartOver: () => Promise<void>
}

export function UnlockScreen({ onUnlock, onStartOver }: UnlockScreenProps) {
  return (
    <UnlockScreenView
      texts={{
        title: textUnlockTitle(),
        intro: textUnlockIntro(),
        button: textUnlockButton(),
        busy: textUnlockBusy(),
        lost: textUnlockLost(),
        lostIntro: textUnlockLostIntro(),
        startOver: textUnlockStartOver(),
        startOverConfirm: textUnlockStartOverConfirm(),
        startOverFailed: textUnlockStartOverFailed(),
      }}
      errorText={cryptoErrorText}
      onErrorCode={(code) => logErrorCode('Ontgrendelen mislukt', code)}
      onUnlock={onUnlock}
      onStartOver={onStartOver}
    />
  )
}
