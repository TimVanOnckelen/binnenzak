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
import { CRYPTO_ERROR_TEXT } from '../format/gezinsplan'
import {
  TEXT_UNLOCK_BUSY,
  TEXT_UNLOCK_BUTTON,
  TEXT_UNLOCK_INTRO,
  TEXT_UNLOCK_LOST,
  TEXT_UNLOCK_LOST_INTRO,
  TEXT_UNLOCK_START_OVER,
  TEXT_UNLOCK_START_OVER_CONFIRM,
  TEXT_UNLOCK_TITLE,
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
        console.error('Ontgrendelen mislukt:', isCryptoError(e) ? e.code : 'onbekend')
        setError(isCryptoError(e) ? e.code : 'onbekend')
        requestAnimationFrame(() => button.current?.focus())
      },
    )
  }

  const startOver = () => {
    if (!window.confirm(TEXT_UNLOCK_START_OVER_CONFIRM)) return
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
      <h1 id="unlock-title">{TEXT_UNLOCK_TITLE}</h1>
      <p>{TEXT_UNLOCK_INTRO}</p>
      <button ref={button} type="button" className="btn btn-ink" onClick={unlock} disabled={busy}>
        {TEXT_UNLOCK_BUTTON}
      </button>
      <p role="status" aria-live="polite" className="small">{busy ? TEXT_UNLOCK_BUSY : ''}</p>
      {error && (
        <p role="alert" className="passphrase-error">
          {error === 'onbekend' ? CRYPTO_ERROR_TEXT['passkey-geannuleerd'] : CRYPTO_ERROR_TEXT[error]}
        </p>
      )}
      <h2>
        <button type="button" className="link-btn" aria-expanded={lost} aria-controls="unlock-lost" onClick={() => setLost((v) => !v)}>
          {TEXT_UNLOCK_LOST}
        </button>
      </h2>
      <div id="unlock-lost" hidden={!lost}>
        <p>{TEXT_UNLOCK_LOST_INTRO}</p>
        <button type="button" className="btn btn-danger" onClick={startOver} disabled={busy}>
          {TEXT_UNLOCK_START_OVER}
        </button>
      </div>
    </main>
  )
}
