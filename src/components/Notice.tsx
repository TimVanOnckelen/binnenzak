import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { NoticeContext, type NoticeApi, type NoticeInput, type NoticeTone } from './useNotice'

// Meer meldingen tegelijk worden onleesbaar; de oudste valt weg.
const MAX_VISIBLE = 3

interface ShownNotice extends NoticeInput {
  id: string
}

const TONE_LABEL: Record<NoticeTone, string> = { info: 'Info', warning: 'Let op', error: 'Fout' }

/**
 * Eén melding. Alleen te sluiten door de gebruiker (WCAG 2.2.1: geen tijdslimiet).
 *
 * Geen eigen role: de melding wordt altijd in een live region van de provider gezet die al in
 * de DOM staat. Een role=status/alert-element dat al gevuld wordt toegevoegd, lezen schermlezers
 * niet betrouwbaar voor (WCAG 4.1.3).
 */
export function Notice({ tone, text, onClose }: { tone: NoticeTone; text: string; onClose: () => void }) {
  // Escape op de hele melding, niet alleen op de sluitknop: de knop is het enige focusbare
  // element, maar zo blijft het werken als er later een link of actie bij komt.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
  }
  return (
    <div className={`notice notice-${tone}`} onKeyDown={onKeyDown}>
      <span className="notice-tone">{TONE_LABEL[tone]}</span>
      <span className="notice-text">{text}</span>
      <button type="button" className="icon-btn small" aria-label="Melding sluiten" onClick={onClose}>
        ×
      </button>
    </div>
  )
}

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<ShownNotice[]>([])
  const counter = useRef(0)
  const regionRef = useRef<HTMLElement>(null)

  const notify = useCallback((n: NoticeInput) => {
    const id = n.id ?? `notice-${++counter.current}`
    setNotices((list) => [...list.filter((x) => x.id !== id), { ...n, id }].slice(-MAX_VISIBLE))
  }, [])

  const dismiss = useCallback((id: string) => setNotices((list) => list.filter((x) => x.id !== id)), [])

  const api: NoticeApi = useMemo(() => ({ notify, dismiss }), [notify, dismiss])

  // Na sluiten met het toetsenbord mag de focus niet op <body> vallen (WCAG 2.4.3): ga naar de
  // sluitknop van een volgende melding, zodat iemand ze snel na elkaar kan wegklikken.
  const closeByUser = (id: string) => {
    const region = regionRef.current
    const hadFocus = !!region && region.contains(document.activeElement)
    dismiss(id)
    if (!hadFocus || !region) return
    requestAnimationFrame(() => {
      const next = region.querySelector<HTMLButtonElement>('.notice button')
      next?.focus()
    })
  }

  const render = (list: ShownNotice[]) =>
    list.map((n) => <Notice key={n.id} tone={n.tone} text={n.text} onClose={() => closeByUser(n.id)} />)

  return (
    <NoticeContext.Provider value={api}>
      {/*
        Meldingen staan in de paginaflow, bovenaan en vóór de app in de DOM:
        - ze liggen nooit over een knop of veld, dus de focus raakt nooit verborgen (WCAG 2.4.11)
          en ze bedekken bij zoom of op een smal scherm geen inhoud (1.4.10);
        - de sluitknop is het eerste wat Tab bereikt, zonder door de hele pagina te moeten (2.1.1).
        Beide live regions staan er altijd, ook leeg, zodat een nieuwe melding wel wordt
        voorgelezen. Fouten onderbreken (assertive); info en waarschuwingen wachten (polite).
      */}
      <div className="notice-shell">
        {/* Alleen een benoemde landmark als er iets in staat: een lege "Meldingen" is ruis. */}
        <section className="notices" aria-label={notices.length > 0 ? 'Meldingen' : undefined} ref={regionRef}>
          <div className="notices-live" role="status" aria-live="polite">
            {render(notices.filter((n) => n.tone !== 'error'))}
          </div>
          <div className="notices-live" role="alert" aria-live="assertive">
            {render(notices.filter((n) => n.tone === 'error'))}
          </div>
        </section>
        <div className="notice-main">{children}</div>
      </div>
    </NoticeContext.Provider>
  )
}
