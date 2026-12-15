/*
 * Ontgrendelscherm (#12, toestand `vergrendeld` van spec versleuteling.md §3.3).
 *
 * Waarom een eigen scherm vóór de app en geen dialoog erin: in deze toestand mag de app geen
 * records lezen of schrijven. Zo bestaat er geen editor of autosave die een leeg plan zou bewaren.
 *
 * Toegankelijkheid: één duidelijke knop met de focus, de bezig-toestand in een live region, en
 * fouten met role=alert. "Passkey kwijt?" is een gewone knop, geen verborgen gebaar.
 */
import { useEffect, useRef, useState } from 'react'
import { isCryptoError, type CryptoErrorCode } from '@binnenzak/core'
import { cryptoErrorText } from '../format/gezinsplan'
import { recordErrorCode } from '../diagnose'
import {
  textUnlockBusy,
  textUnlockButton,
  textUnlockIntro,
  textUnlockLost,
  textUnlockLostIntro,
  textUnlockStartOver,
  textUnlockStartOverConfirm,
  textUnlockTitle,
} from './texts'

export interface UnlockScreenProps {
  onUnlock: () => Promise<void>
  onStartOver: () => Promise<void>
}

export function UnlockScreen({ onUnlock, onStartOver }: UnlockScreenProps) {
  const button = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<CryptoErrorCode | 'onbekend' | null>(null)
  const [lost, setLost] = useState(false)

  useEffect(() => {
    button.current?.focus()
  }, [])

  const unlock = () => {
    if (busy) return
    setBusy(true)
    setError(null)
    // Geen await vóór onUnlock: WebAuthn vraagt een gebruikersgebaar (deze klik).
    onUnlock().then(
      () => setBusy(false),
      (e: unknown) => {
        setBusy(false)
        // Alleen de code loggen, nooit iets van de passkey (ADR-0001).
        const code = isCryptoError(e) ? e.code : 'onbekend'
        recordErrorCode(code)
        console.error('Ontgrendelen mislukt:', code)
        setError(isCryptoError(e) ? e.code : 'onbekend')
        requestAnimationFrame(() => button.current?.focus())
      },
    )
  }

  const startOver = () => {
    if (!window.confirm(textUnlockStartOverConfirm())) return
    setBusy(true)
    onStartOver().then(
      () => window.location.reload(),
      () => {
        setBusy(false)
        setError('onbekend')
      },
    )
  }

  return (
    <main className="unlock-screen" aria-labelledby="unlock-title">
      <h1 id="unlock-title">{textUnlockTitle()}</h1>
      <p>{textUnlockIntro()}</p>
      <button ref={button} type="button" className="btn btn-ink" onClick={unlock} disabled={busy}>
        {textUnlockButton()}
      </button>
      <p role="status" aria-live="polite" className="small">{busy ? textUnlockBusy() : ''}</p>
      {error && (
        <p role="alert" className="passphrase-error">
          {error === 'onbekend' ? cryptoErrorText('passkey-geannuleerd') : cryptoErrorText(error)}
        </p>
      )}
      <h2>
        <button type="button" className="link-btn" aria-expanded={lost} aria-controls="unlock-lost" onClick={() => setLost((v) => !v)}>
          {textUnlockLost()}
        </button>
      </h2>
      <div id="unlock-lost" hidden={!lost}>
        <p>{textUnlockLostIntro()}</p>
        <button type="button" className="btn btn-danger" onClick={startOver} disabled={busy}>
          {textUnlockStartOver()}
        </button>
      </div>
    </main>
  )
}
