/*
 * Ontgrendelscherm (#12, toestand `vergrendeld` van spec versleuteling.md §3.3; #172 verhuisd uit
 * Gezinsplan, components/UnlockScreen.tsx).
 *
 * Waarom een eigen scherm vóór de app en geen dialoog erin: in deze toestand mag de app geen
 * records lezen of schrijven. Zo bestaat er geen editor of autosave die een leeg document zou
 * bewaren.
 *
 * Toegankelijkheid: één duidelijke knop met de focus, de bezig-toestand in een live region, en
 * fouten met role=alert. "Passkey kwijt?" is een gewone knop, geen verborgen gebaar.
 * Alle teksten komen van de app (B-07); dit pakket heeft geen eigen zinnen.
 */
import { useEffect, useRef, useState } from 'react'
import { isCryptoError, type CryptoErrorCode } from '@binnenzak/core'

export interface UnlockScreenTexts {
  title: string
  intro: string
  button: string
  busy: string
  lost: string
  lostIntro: string
  startOver: string
  /** De bevestiging vóór "Opnieuw beginnen": zegt dat alles op dit toestel weggaat. */
  startOverConfirm: string
  /**
   * De melding als "Opnieuw beginnen" mislukt. Waarom een eigen tekst en geen foutcode van het
   * ontgrendelen: er was geen passkey in het spel, dus een passkeymelding zou misleiden (WCAG 3.3.1).
   */
  startOverFailed: string
}

export interface UnlockScreenViewProps {
  texts: UnlockScreenTexts
  /** De tekst bij een foutcode. Nooit de melding van de fout zelf (ADR-0001). */
  errorText: (code: CryptoErrorCode) => string
  /** Alleen de code, voor de log van de app. Nooit iets van de passkey (ADR-0001). */
  onErrorCode?: (code: CryptoErrorCode | 'onbekend') => void
  onUnlock: () => Promise<void>
  onStartOver: () => Promise<void>
}

export function UnlockScreenView({ texts, errorText, onErrorCode, onUnlock, onStartOver }: UnlockScreenViewProps) {
  const button = useRef<HTMLButtonElement>(null)
  const startOverButton = useRef<HTMLButtonElement>(null)
  const [busy, setBusyState] = useState(false)
  // Waarom ook een ref: de ontgrendelknop is aria-disabled en niet disabled, dus de browser houdt
  // een tweede klik niet meer tegen. Een ref is meteen bijgewerkt, ook vóór de volgende render, zodat
  // een dubbelklik nooit twee WebAuthn-vragen start.
  const busyRef = useRef(false)
  const setBusy = (v: boolean) => {
    busyRef.current = v
    setBusyState(v)
  }
  const [error, setError] = useState<CryptoErrorCode | 'onbekend' | null>(null)
  const [lost, setLost] = useState(false)
  const [startOverFailed, setStartOverFailed] = useState(false)

  useEffect(() => {
    button.current?.focus()
  }, [])

  /*
   * "Opnieuw beginnen" mislukt: de knop was tijdens het wissen disabled en verloor zo de focus.
   * Zet ze terug, zodat toetsenbord- en schermlezergebruikers niet op de body belanden (WCAG
   * 2.4.3). Waarom in een effect en niet in een requestAnimationFrame: het effect loopt pas na de
   * render waarin de knop weer enabled is. Een animatieframe kon daarvoor vallen, en focus() op
   * een disabled knop doet niets.
   * Waarom deze knop wel disabled blijft en de ontgrendelknop niet: tijdens het wissen mag er
   * niets anders gebeuren, en het wissen start na een bevestigingsvenster, niet in een
   * passkey-vraag waarbij de gebruiker op de knop blijft staan.
   */
  useEffect(() => {
    if (startOverFailed) startOverButton.current?.focus()
  }, [startOverFailed])

  const unlock = () => {
    if (busyRef.current) return
    setBusy(true)
    setError(null)
    setStartOverFailed(false)
    // Geen await vóór onUnlock: WebAuthn vraagt een gebruikersgebaar (deze klik).
    onUnlock().then(
      () => setBusy(false),
      (e: unknown) => {
        setBusy(false)
        // Alleen de code, nooit iets van de passkey (ADR-0001).
        const code = isCryptoError(e) ? e.code : 'onbekend'
        onErrorCode?.(code)
        setError(code)
        requestAnimationFrame(() => button.current?.focus())
      },
    )
  }

  const startOver = () => {
    if (busyRef.current) return
    if (!window.confirm(texts.startOverConfirm)) return
    setBusy(true)
    setError(null)
    setStartOverFailed(false)
    onStartOver().then(
      () => window.location.reload(),
      () => {
        setBusy(false)
        // Geen foutcode en geen melding van de fout: die kan namen uit de opslag bevatten (ADR-0001).
        // De focus gaat terug naar de knop in het effect bovenaan.
        setStartOverFailed(true)
      },
    )
  }

  return (
    <main className="unlock-screen" aria-labelledby="unlock-title">
      <h1 id="unlock-title">{texts.title}</h1>
      <p>{texts.intro}</p>
      {/*
        aria-disabled en niet disabled (WCAG 2.4.3, 2.4.7): deze knop heeft de focus terwijl de
        passkey-vraag van het toestel loopt. Een disabled knop laat de focus vallen naar de body,
        en annuleert iemand de vraag, dan staat ze nergens. `unlock` negeert een klik zolang `busy`.
      */}
      <button ref={button} type="button" className="btn btn-ink" onClick={unlock} aria-disabled={busy}>
        {texts.button}
      </button>
      <p role="status" aria-live="polite" className="small">{busy ? texts.busy : ''}</p>
      {error && (
        <p role="alert" className="passphrase-error">
          {errorText(error === 'onbekend' ? 'passkey-geannuleerd' : error)}
        </p>
      )}
      <h2>
        <button type="button" className="link-btn" aria-expanded={lost} aria-controls="unlock-lost" onClick={() => setLost((v) => !v)}>
          {texts.lost}
        </button>
      </h2>
      <div id="unlock-lost" hidden={!lost}>
        <p>{texts.lostIntro}</p>
        <button ref={startOverButton} type="button" className="btn btn-danger" onClick={startOver} disabled={busy}>
          {texts.startOver}
        </button>
        {startOverFailed && (
          <p role="alert" className="passphrase-error">
            {texts.startOverFailed}
          </p>
        )}
      </div>
    </main>
  )
}
