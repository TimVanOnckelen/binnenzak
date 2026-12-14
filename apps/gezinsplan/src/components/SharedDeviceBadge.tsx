import { Button } from '@binnenzak/ui'
/*
 * Badge "Gedeeld toestel" in de topbar (#13, ADR-0007).
 *
 * Waarom tekst en geen icoon of kleur: de modus moet voor iedereen zichtbaar zijn, ook met een
 * schermlezer of zonder kleurwaarneming (WCAG 1.4.1). Waarom een knop met uitleg en geen
 * schakelaar: de organisatie legt de modus op, de gebruiker kan hem niet uitzetten (B-01).
 */
import { useEffect, useId, useRef, useState } from 'react'
import { TEXT_SHARED_BADGE, textSharedExplain } from './texts'

export function SharedDeviceBadge({ idleMinutes }: { idleMinutes: number }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="shared-badge" ref={ref}>
      <Button
        variant="bare"
        ref={button}
        className="shared-badge-btn"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        {TEXT_SHARED_BADGE}
      </Button>
      <div id={panelId} className="shared-badge-panel" hidden={!open}>
        <p>{textSharedExplain(idleMinutes)}</p>
      </div>
    </div>
  )
}
