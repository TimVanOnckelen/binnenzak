/*
 * Dialoog voor de wachtwoordzin van een los bestand (#12, laag 3, spec versleuteling.md §4; #172
 * verhuisd uit Gezinsplan, components/PassphraseDialog.tsx).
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
 * - Nooit de zin in een melding of log. Meldingen komen uit vaste teksten van de app (`errorText`).
 * - Plakken en wachtwoordmanagers mogen (`autocomplete`), §4.2, behalve in de modus `shared`.
 * - De regels voor een nieuwe zin (B-26, minstens 12 tekens) komen uit @binnenzak/core
 *   (checkNewPassphrase, PASSPHRASE_MAX), ongewijzigd.
 *
 * Toegankelijkheid: native <dialog> met showModal (focusval en Esc), labels bij elk veld, de
 * fout met role=alert en aria-invalid, de bezig-toestand in een live region (§4.3).
 * Alle teksten komen van de app (B-07); dit pakket heeft geen eigen zinnen.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { checkNewPassphrase, isCryptoError, PASSPHRASE_MAX, type CryptoErrorCode } from '@binnenzak/core'

export interface PassphraseDialogTexts {
  exportTitle: string
  openTitle: string
  reopened: string
  exportIntro: string
  openIntro: string
  noRecovery: string
  label: string
  repeatLabel: string
  hint: string
  show: string
  encrypting: string
  opening: string
  ready: string
  save: string
  encrypt: string
  open: string
  savePlain: string
  cancel: string
}

export type PassphraseRequest = { mode: 'export'; reopened?: boolean } | { mode: 'open' }

export interface PassphraseDialogViewProps {
  texts: PassphraseDialogTexts
  /** De tekst bij een foutcode. Nooit de zin of de melding van de fout (ADR-0001). */
  errorText: (code: CryptoErrorCode) => string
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
  /**
   * Gedeeld toestel (#13, ADR-0007). Dan biedt de dialoog de zin niet aan de wachtwoordmanager
   * van de browser aan: die opslag valt buiten de wipe van de sessie (spec §4.2).
   */
  shared?: boolean
}

/** Codes die in de dialoog zelf getoond worden, zodat de gebruiker meteen kan verbeteren. */
const INLINE: ReadonlySet<CryptoErrorCode> = new Set(['zin-te-kort', 'zin-te-lang', 'zinnen-verschillen', 'verkeerde-zin'])

type Phase = 'invoer' | 'bezig' | 'klaar'

/*
 * Waarom op een gedeeld toestel geen autocomplete (spec §4.2, ADR-0007): de wipe van de modus
 * `shared` wist IndexedDB en localStorage, niet de opgeslagen wachtwoorden van de browser. Een
 * opgeslagen zin vult de browser dan in voor de volgende gebruiker van hetzelfde profiel, en met
 * profielsynchronisatie gaat ze naar de cloud van de browserleverancier (ADR-0010).
 * `autocomplete="off"` alleen volstaat niet: Chrome negeert het voor de vraag "Wachtwoord
 * opslaan?". De data-attributen zijn de bekende signalen voor 1Password, LastPass, Bitwarden en
 * Dashlane. type="password" blijft: anders leest een schermlezer de zin voor en toont het scherm
 * ze aan wie meekijkt. Dat de browser toch nog kan aanbieden, is een restrisico (§4.2).
 */
const SHARED_FIELD = {
  autoComplete: 'off',
  'data-1p-ignore': '',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
} as const

export function PassphraseDialogView({
  texts,
  errorText,
  request,
  onEncrypt,
  onSave,
  onSavePlain,
  onOpen,
  onFail,
  onClose,
  shared = false,
}: PassphraseDialogViewProps) {
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const first = useRef<HTMLInputElement>(null)
  const repeat = useRef<HTMLInputElement>(null)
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
          // De focus naar het veld dat fout is (WCAG 3.3.1): bij twee verschillende zinnen is dat
          // de herhaling, die net leeggemaakt werd; anders het eerste veld.
          ;(err.code === 'zinnen-verschillen' ? repeat.current : first.current)?.focus()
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
  const busyText = isExport ? texts.encrypting : texts.opening
  /*
   * Welk veld is fout (WCAG 3.3.1, 4.1.2)? 'zinnen-verschillen' hoort bij de herhaling, elke andere
   * fout bij het eerste veld. Waarom niet op beide: een schermlezer meldt dan "ongeldig" op een
   * veld dat juist is, en op het herhaalveld zonder uitleg als de melding er niet aan hangt.
   */
  const repeatIsWrong = error === 'zinnen-verschillen'
  const firstIsWrong = error !== null && !repeatIsWrong
  const describedBy = [isExport ? hintId : null, firstIsWrong ? errorId : null].filter(Boolean).join(' ') || undefined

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
      <form className="info-body" onSubmit={submit} noValidate autoComplete={shared ? 'off' : undefined}>
        <h2 id={`${id}-titel`}>{isExport ? texts.exportTitle : texts.openTitle}</h2>
        <div id={`${id}-intro`}>
          {isExport && request.reopened && <p>{texts.reopened}</p>}
          <p>{isExport ? texts.exportIntro : texts.openIntro}</p>
          {isExport && <p className="passphrase-warning"><strong>{texts.noRecovery}</strong></p>}
        </div>

        {phase !== 'klaar' && (
          <>
            <div className="field">
              <label htmlFor={`${id}-zin`}>{texts.label}</label>
              <input
                ref={first}
                id={`${id}-zin`}
                type={show ? 'text' : 'password'}
                {...(shared ? SHARED_FIELD : { autoComplete: isExport ? 'new-password' : 'current-password' })}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                maxLength={PASSPHRASE_MAX * 2}
                value={zin}
                disabled={phase === 'bezig'}
                aria-invalid={firstIsWrong ? true : undefined}
                aria-describedby={describedBy}
                onChange={(e) => setZin(e.target.value)}
              />
            </div>
            {isExport && (
              <div className="field">
                <label htmlFor={`${id}-herhaling`}>{texts.repeatLabel}</label>
                <input
                  ref={repeat}
                  id={`${id}-herhaling`}
                  type={show ? 'text' : 'password'}
                  {...(shared ? SHARED_FIELD : { autoComplete: 'new-password' })}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  maxLength={PASSPHRASE_MAX * 2}
                  value={herhaling}
                  disabled={phase === 'bezig'}
                  aria-invalid={repeatIsWrong ? true : undefined}
                  aria-describedby={repeatIsWrong ? errorId : undefined}
                  onChange={(e) => setHerhaling(e.target.value)}
                />
              </div>
            )}
            {isExport && <p id={hintId} className="muted small">{texts.hint}</p>}
            <label className="check">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} disabled={phase === 'bezig'} />
              {texts.show}
            </label>
          </>
        )}

        {error && (
          <p id={errorId} className="passphrase-error" role="alert">
            {errorText(error)}
          </p>
        )}
        {/* Altijd in de DOM, zodat schermlezers de wijziging aankondigen (aria-live). */}
        <p role="status" aria-live="polite" className="small">
          {phase === 'bezig' ? busyText : phase === 'klaar' ? texts.ready : ''}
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
              {texts.save}
            </button>
          ) : (
            <button type="submit" className="btn btn-ink" disabled={phase === 'bezig'}>
              {isExport ? texts.encrypt : texts.open}
            </button>
          )}
          {isExport && request.reopened && onSavePlain && phase === 'invoer' && (
            <button type="button" className="btn" onClick={onSavePlain}>
              {texts.savePlain}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={phase === 'bezig'}>
            {texts.cancel}
          </button>
        </div>
      </form>
    </dialog>
  )
}
