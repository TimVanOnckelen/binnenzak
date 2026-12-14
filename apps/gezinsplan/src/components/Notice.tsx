import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { NoticeContext, type NoticeApi, type NoticeInput, type NoticeTone } from './useNotice'

// Meer meldingen tegelijk worden onleesbaar; de oudste valt weg.
const MAX_VISIBLE = 3

interface ShownNotice extends NoticeInput {
  id: string
}

/**
 * Sneltoets naar de nieuwste melding (WCAG 2.1.1, 2.4.3). Meldingen staan bovenaan, terwijl ze
 * meestal ontstaan diep in een plan; zonder sneltoets moet een toetsenbordgebruiker met
 * Shift+Tab door de hele pagina terug. Alt+Shift+M ("melding") botst niet met de sneltoetsen
 * van de editor of van de browser, en wordt alleen onderschept als er een melding is.
 */
const isJumpShortcut = (e: globalThis.KeyboardEvent) =>
  e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyM'

const TONE_LABEL: Record<NoticeTone, string> = { info: 'Info', warning: 'Let op', error: 'Fout' }

/**
 * Eén melding. Alleen te sluiten door de gebruiker (WCAG 2.2.1: geen tijdslimiet).
 *
 * Geen eigen role: de melding wordt altijd in een live region van de provider gezet die al in
 * de DOM staat. Een role=status/alert-element dat al gevuld wordt toegevoegd, lezen schermlezers
 * niet betrouwbaar voor (WCAG 4.1.3).
 */
export function Notice({
  id,
  tone,
  text,
  action,
  actions,
  onClose,
}: {
  id?: string
  tone: NoticeTone
  text: string
  action?: NoticeInput['action']
  actions?: NoticeInput['actions']
  onClose: () => void
}) {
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
    <div className={`notice notice-${tone}`} data-notice-id={id} onKeyDown={onKeyDown}>
      <span className="notice-tone">{TONE_LABEL[tone]}</span>
      <span className="notice-text">{text}</span>
      {[...(action ? [action] : []), ...(actions ?? [])].map((a) => (
        <button key={a.label} type="button" className="link-btn inline notice-action" onClick={a.onSelect}>
          {a.label}
        </button>
      ))}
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

  const mainRef = useRef<HTMLDivElement>(null)
  // Het laatste element buiten de meldingen dat de focus had: daar keert de gebruiker naar terug
  // na het sluiten van de laatste melding (WCAG 2.4.3), in plaats van op <body> te belanden.
  const lastOutside = useRef<HTMLElement | null>(null)
  const pendingFocus = useRef<string | null>(null)

  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target
      if (target instanceof HTMLElement && !regionRef.current?.contains(target)) lastOutside.current = target
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [])

  const notify = useCallback((n: NoticeInput) => {
    const id = n.id ?? `notice-${++counter.current}`
    const { focus, ...rest } = n
    if (focus) pendingFocus.current = id
    // Een bestaande melding op haar plaats vervangen: verplaatsen zou het DOM-element verhuizen,
    // en een knop met de focus verliest die dan in sommige browsers (WCAG 2.4.3).
    setNotices((list) =>
      list.some((x) => x.id === id)
        ? list.map((x) => (x.id === id ? { ...rest, id } : x))
        : [...list, { ...rest, id }].slice(-MAX_VISIBLE),
    )
  }, [])

  const dismiss = useCallback((id: string) => setNotices((list) => list.filter((x) => x.id !== id)), [])

  // Na sluiten mag de focus niet op <body> vallen (WCAG 2.4.3): eerst naar de eerste knop van een
  // volgende melding, zodat iemand ze snel na elkaar kan afhandelen; is er geen meer, dan terug
  // naar waar de gebruiker vandaan kwam; bestaat dat niet meer, naar de inhoud. Gedeeld door de
  // sluitknop en door `close` (een actie die de melding afhandelt), zodat beide hetzelfde doen.
  const close = useCallback((id: string) => {
    const region = regionRef.current
    const hadFocus = !!region && region.contains(document.activeElement)
    dismiss(id)
    if (!hadFocus || !region) return
    requestAnimationFrame(() => {
      const next = region.querySelector<HTMLButtonElement>('.notice button')
      if (next) return next.focus()
      const origin = lastOutside.current
      if (origin && origin.isConnected && !origin.closest('[inert], [hidden]') && !(origin as HTMLButtonElement).disabled) {
        origin.focus()
        if (document.activeElement === origin) return
      }
      mainRef.current?.focus()
    })
  }, [dismiss])

  const api: NoticeApi = useMemo(() => ({ notify, dismiss, close }), [notify, dismiss, close])

  // Een fout na een handeling van de gebruiker (afbeelding invoegen, foto kiezen, exporteren)
  // krijgt op vraag van de oproeper meteen de focus: de melding staat bovenaan, ver van de plek
  // waar ze ontstond (WCAG 2.4.3). Niet standaard, zodat bv. een fout bij automatisch bewaren
  // niemand midden in een zin uit het tekstvak haalt (WCAG 3.2.2).
  useEffect(() => {
    const id = pendingFocus.current
    if (!id) return
    pendingFocus.current = null
    const btn = regionRef.current?.querySelector<HTMLButtonElement>(`[data-notice-id="${CSS.escape(id)}"] button`)
    if (!btn) return
    const raf = requestAnimationFrame(() => btn.focus())
    return () => cancelAnimationFrame(raf)
  }, [notices])

  // De hoogte van de meldingen als CSS-variabele: in de smalle weergave zijn ze sticky en moeten
  // de werkbalk en scroll-padding-top eronder schuiven, anders verdwijnt een element met focus
  // onder de melding (WCAG 2.4.11). Zonder ResizeObserver (oude browser, tests) blijft het 0.
  useEffect(() => {
    const region = regionRef.current
    if (!region || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    const ro = new ResizeObserver(() => root.style.setProperty('--notices-h', `${region.offsetHeight}px`))
    ro.observe(region)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--notices-h')
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (!isJumpShortcut(e)) return
      const buttons = regionRef.current?.querySelectorAll<HTMLButtonElement>('.notice button')
      const newest = buttons?.[buttons.length - 1]
      if (!newest) return
      e.preventDefault()
      newest.focus()
    }
    // Capture: de editor (ProseMirror) mag de toets niet eerst opslokken.
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [])

  const render = (list: ShownNotice[]) =>
    list.map((n) => (
      <Notice key={n.id} id={n.id} tone={n.tone} text={n.text} action={n.action} actions={n.actions} onClose={() => close(n.id)} />
    ))

  return (
    <NoticeContext.Provider value={api}>
      {/*
        Meldingen staan in de paginaflow, bovenaan en vóór de app in de DOM:
        - ze liggen nooit over een knop of veld, dus de focus raakt nooit verborgen (WCAG 2.4.11)
          en ze bedekken bij zoom of op een smal scherm geen inhoud (1.4.10);
        - de sluitknop is het eerste wat Tab bereikt, zonder door de hele pagina te moeten (2.1.1);
          van diep in het plan kom je er met Alt+Shift+M, of de oproeper zet de focus er zelf op.
        In de smalle weergave schuift de hele pagina; daar blijven ze sticky in beeld (zie app.css).
        Beide live regions staan er altijd, ook leeg, zodat een nieuwe melding wel wordt
        voorgelezen. Fouten onderbreken (assertive); info en waarschuwingen wachten (polite).
      */}
      <div className="notice-shell">
        {/* Alleen een benoemde landmark als er iets in staat: een lege "Meldingen" is ruis. */}
        <section
          className="notices"
          aria-label={notices.length > 0 ? 'Meldingen' : undefined}
          aria-keyshortcuts={notices.length > 0 ? 'Alt+Shift+M' : undefined}
          ref={regionRef}
        >
          <div className="notices-live" role="status" aria-live="polite">
            {render(notices.filter((n) => n.tone !== 'error'))}
          </div>
          <div className="notices-live" role="alert" aria-live="assertive">
            {render(notices.filter((n) => n.tone === 'error'))}
          </div>
        </section>
        {/* tabIndex -1: alleen een terugvalplek voor de focus na het sluiten van een melding. */}
        <div className="notice-main" ref={mainRef} tabIndex={-1}>
          {children}
        </div>
      </div>
    </NoticeContext.Provider>
  )
}
