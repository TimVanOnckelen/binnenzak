/*
 * Dialoog voor de wachtwoordzin van een los bestand (#12, laag 3, spec versleuteling.md §4).
 *
 * Twee standen:
 * - export: zin twee keer typen, versleutelen, en dan pas bewaren met een aparte knop. Waarom
 *   twee stappen: PBKDF2 duurt tot ±1 s, en de bestandskiezer van de browser vraagt een vers
 *   gebruikersgebaar. Na het wachten zou de kiezer geweigerd kunnen worden (PermissionError).
 * - open: de zin vragen. Bij een verkeerde zin blijft de dialoog open en vraagt ze opnieuw
 *   (§6: geen limiet op pogingen, een aanval kan toch offline).
 *
 * Privacy en veiligheid:
 * - De zin leeft alleen in de state van deze dialoog en verdwijnt bij het sluiten (unmount).
 *   Na het versleutelen of bij een fout wissen we de velden meteen.
 * - Nooit de zin in een melding of log. Meldingen komen uit vaste teksten (CRYPTO_ERROR_TEXT).
 * - Plakken en wachtwoordmanagers mogen (`autocomplete`), §4.2.
 *
 * Toegankelijkheid: native <dialog> met showModal (focusval en Esc), labels bij elk veld, de
 * fout met role=alert en aria-invalid, de bezig-toestand in een live region (§4.3).
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { checkNewPassphrase, isCryptoError, PASSPHRASE_MAX, type CryptoErrorCode } from '@binnenzak/core'
import { CRYPTO_ERROR_TEXT } from '../format/gezinsplan'
import {
  TEXT_PASSPHRASE_CANCEL,
  TEXT_PASSPHRASE_ENCRYPT,
  TEXT_PASSPHRASE_ENCRYPTING,
  TEXT_PASSPHRASE_EXPORT_INTRO,
  TEXT_PASSPHRASE_EXPORT_TITLE,
  TEXT_PASSPHRASE_HINT,
  TEXT_PASSPHRASE_LABEL,
  TEXT_PASSPHRASE_NO_RECOVERY,
  TEXT_PASSPHRASE_OPEN,
  TEXT_PASSPHRASE_OPEN_INTRO,
  TEXT_PASSPHRASE_OPEN_TITLE,
  TEXT_PASSPHRASE_OPENING,
  TEXT_PASSPHRASE_READY,
  TEXT_PASSPHRASE_REOPENED,
  TEXT_PASSPHRASE_REPEAT_LABEL,
  TEXT_PASSPHRASE_SAVE,
  TEXT_PASSPHRASE_SAVE_PLAIN,
  TEXT_PASSPHRASE_SHOW,
} from './texts'

export type PassphraseRequest = { mode: 'export'; reopened?: boolean } | { mode: 'open' }

export interface PassphraseDialogProps {
  request: PassphraseRequest
  /** Export: versleutelt het plan en geeft de bestandstekst terug. */
  onEncrypt: (zin: string) => Promise<string>
  /** Export: bewaart de versleutelde tekst. Loopt binnen de klik op "Bestand bewaren". */
  onSave: (text: string) => void
  /** Export na het openen van een versleuteld bestand: bewust onversleuteld bewaren (§4.1). */
  onSavePlain?: () => void
  /** Open: ontsleutelt en opent. Een CryptoError `verkeerde-zin` laat opnieuw vragen. */
  onOpen: (zin: string) => Promise<void>
  /** Een fout die de dialoog niet zelf afhandelt. De dialoog sluit; de oproeper toont een melding. */
  onFail: (error: unknown) => void
  onClose: () => void
}

/** Codes die in de dialoog zelf getoond worden, zodat de gebruiker meteen kan verbeteren. */
const INLINE: ReadonlySet<CryptoErrorCode> = new Set(['zin-te-kort', 'zin-te-lang', 'zinnen-verschillen', 'verkeerde-zin'])

type Phase = 'invoer' | 'bezig' | 'klaar'

export function PassphraseDialog({ request, onEncrypt, onSave, onSavePlain, onOpen, onFail, onClose }: PassphraseDialogProps) {
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const first = useRef<HTMLInputElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const encrypted = useRef<string | null>(null)
  const [zin, setZin] = useState('')
  const [herhaling, setHerhaling] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState<CryptoErrorCode | null>(null)
  const [phase, setPhase] = useState<Phase>('invoer')
  const isExport = request.mode === 'export'

  useEffect(() => {
    const d = ref.current
    if (!d) return
    // jsdom kent showModal niet overal; de browser wel.
    if (!d.open) {
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
    }
    first.current?.focus()
    return () => {
      // De versleutelde tekst niet langer vasthouden dan nodig.
      encrypted.current = null
    }
  }, [])

  useEffect(() => {
    if (phase === 'klaar') saveButton.current?.focus()
  }, [phase])

  const fail = (e: unknown) => {
    setZin('')
    setHerhaling('')
    if (isCryptoError(e) && INLINE.has(e.code)) {
      setError(e.code)
      setPhase('invoer')
      requestAnimationFrame(() => first.current?.focus())
      return
    }
    onFail(e)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (phase !== 'invoer') return
    setError(null)
    if (isExport) {
      try {
        checkNewPassphrase(zin, herhaling)
      } catch (err) {
        if (isCryptoError(err)) {
          // Bij twee verschillende zinnen alleen de herhaling wissen: de eerste kan juist zijn.
          if (err.code === 'zinnen-verschillen') setHerhaling('')
          setError(err.code)
          first.current?.focus()
          return
        }
        throw err
      }
      setPhase('bezig')
      onEncrypt(zin).then(
        (text) => {
          encrypted.current = text
          setZin('')
          setHerhaling('')
          setPhase('klaar')
        },
        fail,
      )
    } else {
      if (!zin) return
      setPhase('bezig')
      onOpen(zin).then(() => {
        setZin('')
        onClose()
      }, fail)
    }
  }

  const errorId = `${id}-fout`
  const hintId = `${id}-hint`
  const busyText = isExport ? TEXT_PASSPHRASE_ENCRYPTING : TEXT_PASSPHRASE_OPENING
  const describedBy = [isExport ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined

  return (
    <dialog
      ref={ref}
      className="info passphrase-dialog"
      aria-labelledby={`${id}-titel`}
      aria-describedby={`${id}-intro`}
      onCancel={(e) => {
        // Tijdens het afleiden niet sluiten: het resultaat zou dan in het niets landen.
        if (phase === 'bezig') e.preventDefault()
      }}
      onClose={onClose}
    >
      <form className="info-body" onSubmit={submit} noValidate>
        <h2 id={`${id}-titel`}>{isExport ? TEXT_PASSPHRASE_EXPORT_TITLE : TEXT_PASSPHRASE_OPEN_TITLE}</h2>
        <div id={`${id}-intro`}>
          {isExport && request.reopened && <p>{TEXT_PASSPHRASE_REOPENED}</p>}
          <p>{isExport ? TEXT_PASSPHRASE_EXPORT_INTRO : TEXT_PASSPHRASE_OPEN_INTRO}</p>
          {isExport && <p className="passphrase-warning"><strong>{TEXT_PASSPHRASE_NO_RECOVERY}</strong></p>}
        </div>

        {phase !== 'klaar' && (
          <>
            <div className="field">
              <label htmlFor={`${id}-zin`}>{TEXT_PASSPHRASE_LABEL}</label>
              <input
                ref={first}
                id={`${id}-zin`}
                type={show ? 'text' : 'password'}
                autoComplete={isExport ? 'new-password' : 'current-password'}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                maxLength={PASSPHRASE_MAX * 2}
                value={zin}
                disabled={phase === 'bezig'}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy}
                onChange={(e) => setZin(e.target.value)}
              />
            </div>
            {isExport && (
              <div className="field">
                <label htmlFor={`${id}-herhaling`}>{TEXT_PASSPHRASE_REPEAT_LABEL}</label>
                <input
                  id={`${id}-herhaling`}
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  maxLength={PASSPHRASE_MAX * 2}
                  value={herhaling}
                  disabled={phase === 'bezig'}
                  aria-invalid={error === 'zinnen-verschillen' ? true : undefined}
                  onChange={(e) => setHerhaling(e.target.value)}
                />
              </div>
            )}
            {isExport && <p id={hintId} className="muted small">{TEXT_PASSPHRASE_HINT}</p>}
            <label className="check">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} disabled={phase === 'bezig'} />
              {TEXT_PASSPHRASE_SHOW}
            </label>
          </>
        )}

        {error && (
          <p id={errorId} className="passphrase-error" role="alert">
            {CRYPTO_ERROR_TEXT[error]}
          </p>
        )}
        {/* Altijd in de DOM, zodat schermlezers de wijziging aankondigen (aria-live). */}
        <p role="status" aria-live="polite" className="small">
          {phase === 'bezig' ? busyText : phase === 'klaar' ? TEXT_PASSPHRASE_READY : ''}
        </p>

        <div className="dialog-actions">
          {phase === 'klaar' ? (
            <button
              ref={saveButton}
              type="button"
              className="btn btn-ink"
              onClick={() => {
                const text = encrypted.current
                if (text === null) return
                onSave(text)
                encrypted.current = null
                onClose()
              }}
            >
              {TEXT_PASSPHRASE_SAVE}
            </button>
          ) : (
            <button type="submit" className="btn btn-ink" disabled={phase === 'bezig'}>
              {isExport ? TEXT_PASSPHRASE_ENCRYPT : TEXT_PASSPHRASE_OPEN}
            </button>
          )}
          {isExport && request.reopened && onSavePlain && phase === 'invoer' && (
            <button type="button" className="btn" onClick={onSavePlain}>
              {TEXT_PASSPHRASE_SAVE_PLAIN}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={phase === 'bezig'}>
            {TEXT_PASSPHRASE_CANCEL}
          </button>
        </div>
      </form>
    </dialog>
  )
}
