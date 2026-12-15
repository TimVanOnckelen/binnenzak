/*
 * Waarschuwing vóór het wissen na inactiviteit in de shell (#106, ADR-0007, WCAG 2.2.1).
 *
 * Zelfde gedrag als in Gezinsplan (apps/gezinsplan/src/components/IdleWarning.tsx), met de teksten
 * van de shell. Waarom een modale alertdialog met de focus op "Ik werk verder": de gebruiker moet
 * de waarschuwing zien en met één toets kunnen verlengen (Enter of Esc), ook met een schermlezer.
 * Gewone activiteit verlengt tijdens de waarschuwing niet (idleTimer.ts): verlengen is een keuze.
 */
import { useEffect, useRef } from 'react'
import { Button } from '@binnenzak/ui'
import { t } from './i18n'

export function IdleWarning({ msLeft, onContinue }: { msLeft: number | null; onContinue: () => void }) {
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
      className="idle-warning"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="idle-warning-titel"
      aria-describedby="idle-warning-tekst"
      // Esc betekent hier "verder": sluiten zonder te kiezen mag de sessie niet beëindigen.
      onCancel={(e) => {
        e.preventDefault()
        onContinue()
      }}
      // Sluit de browser de dialoog toch (Chrome laat cancel niet altijd annuleren): ook dan verder.
      onClose={() => {
        if (open) onContinue()
      }}
    >
      <h2 id="idle-warning-titel">{t('shell.idle.titel')}</h2>
      <p id="idle-warning-tekst">{open ? t('shell.idle.tekst') : ''}</p>
      <Button ref={button} variant="primary" onClick={onContinue}>
        {t('shell.idle.verder')}
      </Button>
    </dialog>
  )
}
