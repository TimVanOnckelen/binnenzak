/*
 * "Nieuw plan": kies een leeg plan of een startsjabloon (#185). Native <dialog> met showModal
 * (focusval en Esc), zoals ConfirmDialog in @binnenzak/ui. De focus start op de eerste keuze; bij
 * annuleren gaat ze terug naar het element dat ze had (WCAG 2.4.3). Alle teksten komen uit
 * nl-BE.json (B-07). Geen netwerk, geen inhoud van de gebruiker.
 */
import { useEffect, useId, useRef } from 'react'
import { t } from '../i18n'
import { STARTKEUZES, keuzeTeksten, type Startkeuze } from '../sjablonen'

export interface StartkeuzeDialogProps {
  onChoose: (keuze: Startkeuze) => void
  onCancel: () => void
}

export function StartkeuzeDialog({ onChoose, onCancel }: StartkeuzeDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const firstRef = useRef<HTMLButtonElement>(null)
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
    firstRef.current?.focus()
  }, [])

  const annuleer = () => {
    onCancel()
    const el = opener.current
    setTimeout(() => el?.focus(), 0)
  }

  return (
    <dialog
      ref={ref}
      className="info confirm-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(e) => {
        e.preventDefault()
        annuleer()
      }}
    >
      <div className="info-body">
        <h2 id={titleId}>{t('sjabloon.kiezen.titel')}</h2>
        <p id={descId}>{t('sjabloon.kiezen.uitleg')}</p>
        <ul className="startkeuzes">
          {STARTKEUZES.map((k, i) => {
            const tekst = keuzeTeksten(k)
            return (
              <li key={k}>
                <button type="button" className="btn" ref={i === 0 ? firstRef : undefined} aria-describedby={`${descId}-${k}`} onClick={() => onChoose(k)}>
                  {tekst.titel}
                </button>
                <p id={`${descId}-${k}`} className="startkeuze-uitleg">{tekst.uitleg}</p>
              </li>
            )
          })}
        </ul>
        <div className="confirm-acties">
          <button type="button" className="btn btn-plain" onClick={annuleer}>{t('sjabloon.kiezen.annuleren')}</button>
        </div>
      </div>
    </dialog>
  )
}
