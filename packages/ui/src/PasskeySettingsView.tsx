/*
 * Ontgrendelen met een passkey aan- of uitzetten (#12, laag 2, spec versleuteling.md §3.3, §3.4;
 * #172 verhuisd uit Gezinsplan, components/PasskeySettings.tsx).
 *
 * Volgorde bij aanzetten (§3.3): eerst de melding dat er geen herstel is, met een knop om een
 * back-up te bewaren. Dan registreren binnen de klik (gebruikersgebaar). Geeft het toestel de
 * PRF-uitvoer pas bij een tweede bevestiging, dan vragen we die met een eigen knop: zonder
 * nieuwe klik kan Safari de tweede vraag weigeren.
 *
 * Waar PRF ontbreekt (`getClientCapabilities` zegt nee), tonen we de knop niet maar een uitleg.
 * Blijkt het pas bij het registreren, dan zeggen we dat, en hoe de nutteloze passkey weg kan.
 *
 * Privacy: geen naam van de gebruiker in de passkey; niets van de passkey in logs (alleen codes).
 * De acties zijn geïnjecteerd (de sleutelring van de app, AppKeyring in @binnenzak/connectors).
 * Alle teksten komen van de app (B-07); dit pakket heeft geen eigen zinnen.
 */
import { useEffect, useRef, useState } from 'react'
import { isCryptoError, type CryptoErrorCode, type Registration } from '@binnenzak/core'

export interface PasskeySettingsTexts {
  title: string
  explain: string
  on: string
  disabledNote: string
  orphan: string
  noRecovery: string
  twice: string
  confirmAgainIntro: string
  busy: string
  backup: string
  enable: string
  confirmAgain: string
  disable: string
  /** De bevestiging vóór het uitzetten. */
  disableConfirm: string
  close: string
}

/** Wat de instellingen nodig hebben (de sleutelring van de app), injecteerbaar voor tests. */
export interface PasskeyActions {
  isOn(): Promise<boolean>
  /** false: zeker niet op dit toestel; null: onbekend. */
  canUse(): Promise<boolean | null>
  register(): Promise<Registration>
  confirm(reg: Registration): Promise<Registration & { prf: Uint8Array<ArrayBuffer> }>
  turnOn(reg: Registration & { prf: Uint8Array<ArrayBuffer> }): Promise<void>
  turnOff(): Promise<void>
}

export interface PasskeySettingsViewProps {
  texts: PasskeySettingsTexts
  /** De tekst bij een foutcode. Nooit de melding van de fout (ADR-0001). */
  errorText: (code: CryptoErrorCode) => string
  /** Alleen de code, voor de log van de app. Nooit iets van de passkey (ADR-0001). */
  onErrorCode?: (code: CryptoErrorCode) => void
  actions: PasskeyActions
  onBackup: () => void
  onChanged: (on: boolean) => void
  onClose: () => void
}

type View = 'laden' | 'uit' | 'aan' | 'niet-mogelijk' | 'bevestig' | 'bezig'

export function PasskeySettingsView({ texts, errorText, onErrorCode, actions, onBackup, onChanged, onClose }: PasskeySettingsViewProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const pending = useRef<Registration | null>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  // Alleen na een keuze van de gebruiker de focus verzetten, niet bij het eerste laden: wie
  // intussen al naar "Sluiten" tabde, mag daar blijven.
  const acted = useRef(false)
  const [view, setView] = useState<View>('laden')
  const [error, setError] = useState<CryptoErrorCode | null>(null)
  const [orphan, setOrphan] = useState(false)

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) {
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
    }
    heading.current?.focus()
    let cancelled = false
    Promise.all([actions.isOn(), actions.canUse()]).then(
      ([on, can]) => {
        if (!cancelled) setView(on ? 'aan' : can === false ? 'niet-mogelijk' : 'uit')
      },
      () => {
        if (!cancelled) setView('niet-mogelijk')
      },
    )
    return () => {
      cancelled = true
      pending.current = null
    }
  }, [actions])

  // WCAG 2.4.3 en 3.2.2: bij elke weergavewissel verdwijnt de knop met de focus. Waarom de kop
  // en niet de volgende knop: na aanzetten zou Enter anders meteen "Passkey uitzetten" kiezen.
  // Alleen bij de tweede bevestiging is de nieuwe knop de enige zinvolle volgende stap.
  useEffect(() => {
    if (!acted.current) return
    if (view === 'bevestig') confirmButton.current?.focus()
    else heading.current?.focus()
  }, [view])

  const fail = (e: unknown, back: View) => {
    const code = isCryptoError(e) ? e.code : 'passkey-geannuleerd'
    onErrorCode?.(code)
    setError(code)
    if (code === 'prf-niet-beschikbaar') {
      setOrphan(true)
      setView('niet-mogelijk')
    } else setView(back)
  }

  const finish = (reg: Registration & { prf: Uint8Array<ArrayBuffer> }) => {
    setView('bezig')
    actions.turnOn(reg).then(
      () => {
        pending.current = null
        setError(null)
        setView('aan')
        onChanged(true)
      },
      (e: unknown) => fail(e, 'uit'),
    )
  }

  // Binnen de klik: geen await vóór register (gebruikersgebaar voor WebAuthn).
  const enable = () => {
    acted.current = true
    setError(null)
    setView('bezig')
    actions.register().then((reg) => {
      if (reg.prf) return finish({ ...reg, prf: reg.prf })
      pending.current = reg
      setView('bevestig')
    }, (e: unknown) => fail(e, 'uit'))
  }

  const confirmAgain = () => {
    const reg = pending.current
    if (!reg) return
    acted.current = true
    setError(null)
    setView('bezig')
    actions.confirm(reg).then(finish, (e: unknown) => fail(e, 'bevestig'))
  }

  const disable = () => {
    if (!window.confirm(texts.disableConfirm)) return
    acted.current = true
    setView('bezig')
    actions.turnOff().then(
      () => {
        setView('uit')
        onChanged(false)
      },
      (e: unknown) => fail(e, 'aan'),
    )
  }

  return (
    <dialog ref={ref} className="info passphrase-dialog" aria-labelledby="passkey-title" onClose={onClose}
      onCancel={(e) => {
        if (view === 'bezig') e.preventDefault()
      }}
    >
      <div className="info-body">
        <h2 id="passkey-title" ref={heading} tabIndex={-1}>{texts.title}</h2>
        <p>{texts.explain}</p>

        {view === 'aan' && (
          <>
            <p><strong>{texts.on}</strong></p>
            <p className="small">{texts.disabledNote}</p>
          </>
        )}
        {view === 'niet-mogelijk' && <p>{errorText('prf-niet-beschikbaar')}</p>}
        {view === 'niet-mogelijk' && orphan && <p className="small">{texts.orphan}</p>}
        {(view === 'uit' || view === 'bevestig') && (
          <>
            <p className="passphrase-warning"><strong>{texts.noRecovery}</strong></p>
            <p className="small">{texts.twice}</p>
          </>
        )}
        {view === 'bevestig' && <p>{texts.confirmAgainIntro}</p>}

        {error && error !== 'prf-niet-beschikbaar' && (
          <p role="alert" className="passphrase-error">{errorText(error)}</p>
        )}
        <p role="status" aria-live="polite" className="small">{view === 'bezig' || view === 'laden' ? texts.busy : ''}</p>

        <div className="dialog-actions">
          {view === 'uit' && (
            <>
              <button type="button" className="btn" onClick={onBackup}>{texts.backup}</button>
              <button type="button" className="btn btn-ink" onClick={enable}>{texts.enable}</button>
            </>
          )}
          {view === 'bevestig' && (
            <button type="button" className="btn btn-ink" ref={confirmButton} onClick={confirmAgain}>{texts.confirmAgain}</button>
          )}
          {view === 'aan' && (
            <button type="button" className="btn btn-danger" onClick={disable}>{texts.disable}</button>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={view === 'bezig'}>{texts.close}</button>
        </div>
      </div>
    </dialog>
  )
}
