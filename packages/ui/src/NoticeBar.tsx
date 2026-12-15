import type { KeyboardEvent } from 'react'
import { Button } from './Button'
import { noticeTextId } from './noticeTextId'

export type NoticeTone = 'info' | 'warning' | 'error'

export interface NoticeBarAction {
  label: string
  onSelect: () => void
}

const TONE_LABEL: Record<NoticeTone, string> = { info: 'Info', warning: 'Let op', error: 'Fout' }

/**
 * Eén melding, alleen de weergave. Alleen te sluiten door de gebruiker (WCAG 2.2.1: geen
 * tijdslimiet). Geen eigen role: de melding hoort in een live region die al in de DOM staat;
 * een role=status/alert-element dat al gevuld wordt toegevoegd, lezen schermlezers niet
 * betrouwbaar voor (WCAG 4.1.3). De live regions en het focusbeheer zitten in de app.
 */
export function NoticeBar({
  id,
  tone,
  text,
  actions = [],
  closeLabel = 'Melding sluiten',
  onClose,
}: {
  id?: string
  tone: NoticeTone
  text: string
  actions?: NoticeBarAction[]
  closeLabel?: string
  onClose: () => void
}) {
  // Escape op de hele melding, niet alleen op de sluitknop, zodat het blijft werken als er een actie bij komt.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
  }
  return (
    <div className={`notice notice-${tone}`} data-notice-id={id} onKeyDown={onKeyDown}>
      <span className="notice-tone">{TONE_LABEL[tone]}</span>
      <span className="notice-text" id={id ? noticeTextId(id) : undefined}>
        {text}
      </span>
      {actions.map((a) => (
        <Button key={a.label} variant="link" inline className="notice-action" onClick={a.onSelect}>
          {a.label}
        </Button>
      ))}
      <Button variant="icon" small aria-label={closeLabel} onClick={onClose}>
        ×
      </Button>
    </div>
  )
}
