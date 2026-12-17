/*
 * Waarschuwing vóór het wissen na inactiviteit (#13, ADR-0007, WCAG 2.2.1; #172 verhuisd uit
 * Gezinsplan, components/IdleWarning.tsx).
 *
 * Waarom een modale alertdialog met de focus op "Ik werk verder": de gebruiker moet de
 * waarschuwing zien en met één toets kunnen verlengen (Enter of Esc), ook met een schermlezer.
 * Gewone activiteit verlengt tijdens de waarschuwing niet (idleTimer.ts): verlengen is een keuze.
 */
import { useEffect, useRef } from 'react'
import { Button } from './Button'

export interface IdleWarningTexts {
  title: string
  warning: string
  continue: string
}

export function IdleWarning({ msLeft, onContinue, texts }: { msLeft: number | null; onContinue: () => void; texts: IdleWarningTexts }) {
  const ref = useRef<HTMLDialogElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const open = msLeft !== null

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      // jsdom kent showModal niet overal; de browser wel.
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
      button.current?.focus()
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close()
      else d.removeAttribute('open')
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      className="info idle-warning"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="idle-warning-title"
      aria-describedby="idle-warning-text"
      // Esc betekent hier "verder": sluiten zonder te kiezen mag het werk niet weggooien.
      onCancel={(e) => {
        e.preventDefault()
        onContinue()
      }}
      // Sluit de browser de dialoog toch (Chrome laat cancel niet altijd annuleren): ook dan verder.
      onClose={() => {
        if (open) onContinue()
      }}
    >
      <div className="info-body">
        <h2 id="idle-warning-title">{texts.title}</h2>
        <p id="idle-warning-text">{open ? texts.warning : ''}</p>
        <Button ref={button} variant="primary" onClick={onContinue}>
          {texts.continue}
        </Button>
      </div>
    </dialog>
  )
}
