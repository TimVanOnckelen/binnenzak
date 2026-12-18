/*
 * Bevestigingsdialoog voor een onomkeerbare handeling (#180). Vervangt window.confirm: die is niet
 * te stijlen, staat niet in de taal van de app en blokkeert de pagina.
 *
 * Toegankelijkheid: native <dialog> met showModal (focusval en Esc), role=alertdialog, de focus op
 * de veilige keuze ("Annuleren"). Bij annuleren (knop, Esc) gaat de focus terug naar het element
 * dat ze had vóór het openen (WCAG 2.4.3). Na bevestigen beslist de oproeper waar de focus heen
 * gaat, want het element kan dan verdwenen zijn.
 * Alle teksten komen van de app (B-07); dit pakket heeft geen eigen zinnen.
 */
import { useEffect, useId, useRef } from 'react'
import { Button } from './Button'

export interface ConfirmDialogTexts {
  title: string
  /** Uitleg bij de titel; wordt als beschrijving van het venster voorgelezen (aria-describedby). */
  description?: string
  confirm: string
  cancel: string
}

export interface ConfirmDialogProps {
  open: boolean
  texts: ConfirmDialogTexts
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({ open, ...rest }: ConfirmDialogProps) {
  // Alleen in de DOM zolang ze open is: zo staan er geen verborgen knoppen in de pagina.
  return open ? <OpenDialog {...rest} /> : null
}

function OpenDialog({ texts, onConfirm, onCancel }: Omit<ConfirmDialogProps, 'open'>) {
  const ref = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // jsdom kent showModal niet overal; de browser wel.
    if (typeof d.showModal === 'function') d.showModal()
    else d.setAttribute('open', '')
    cancelRef.current?.focus()
  }, [])

  const annuleer = () => {
    onCancel()
    // De dialoog verdwijnt eerst; zolang ze modaal is, kan de rest van de pagina de focus niet krijgen.
    const el = opener.current
    setTimeout(() => el?.focus(), 0)
  }

  return (
    <dialog
      ref={ref}
      className="info confirm-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={texts.description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault()
        annuleer()
      }}
    >
      <div className="info-body">
        <h2 id={titleId}>{texts.title}</h2>
        {texts.description ? <p id={descId}>{texts.description}</p> : null}
        <div className="confirm-acties">
          <Button ref={cancelRef} variant="primary" onClick={annuleer}>
            {texts.cancel}
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {texts.confirm}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
