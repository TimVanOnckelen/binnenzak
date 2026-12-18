/*
 * Een kleine modale dialoog voor de gegevens van het plan en van een contactpersoon (#222, B-70): native
 * <dialog> met showModal (focusval en Esc), een titel, de inhoud en onderaan de acties. De velden
 * bewaren live, zoals de rest van de editor (ongedaan maken van de app werkt ook hier); "Klaar" sluit.
 *
 * Een modaal venster maakt de rest van de pagina inert, ook de meldingen: zolang het open is, staan ze in
 * het venster zelf (WCAG 4.1.3). Bij sluiten gaat de focus terug naar het element dat ze had vóór het
 * openen, tenzij de oproeper iets anders kiest (WCAG 2.4.3).
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { NoticeSlot } from '@binnenzak/ui'

interface Props {
  titel: string
  /** Sluiten met Escape, het kruisje of "Klaar". */
  onSluit: () => void
  children: ReactNode
  /** Knoppen onderaan, links van "Klaar". */
  acties?: ReactNode
  klaarLabel: string
  sluitLabel: string
  className?: string
}

export function Dialoog({ titel, onSluit, children, acties, klaarLabel, sluitLabel, className }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  // Het element dat de focus had vóór het openen: bij het renderen vastgelegd, vóórdat een veld in de dialoog de focus neemt.
  const [opener] = useState<HTMLElement | null>(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))
  const titelId = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    // jsdom kent showModal niet overal; de browser wel.
    if (typeof d.showModal === 'function') d.showModal()
    else d.setAttribute('open', '')
    // De focus op het eerste veld, niet op de sluitknop die als eerste in de DOM staat.
    d.querySelector<HTMLElement>('.sp-dialoog-body input, .sp-dialoog-body textarea, .sp-dialoog-body select')?.focus()
    return () => {
      setTimeout(() => opener?.isConnected && opener.focus(), 0)
    }
  }, [opener])

  return (
    <dialog
      ref={ref}
      className={['info', 'sp-dialoog', className].filter(Boolean).join(' ')}
      aria-labelledby={titelId}
      onCancel={(e) => {
        e.preventDefault()
        onSluit()
      }}
    >
      <div className="sp-dialoog-kop">
        <h2 id={titelId}>{titel}</h2>
        <button type="button" className="icon-btn" aria-label={sluitLabel} onClick={onSluit}>×</button>
      </div>
      <NoticeSlot />
      <div className="sp-dialoog-body">{children}</div>
      <div className="sp-dialoog-acties">
        {acties}
        <button type="button" className="btn btn-ink" onClick={onSluit}>{klaarLabel}</button>
      </div>
    </dialog>
  )
}
