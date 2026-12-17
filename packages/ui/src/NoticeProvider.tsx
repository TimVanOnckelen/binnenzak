/* Meldingen met live-regio's (#4, #134; #174 verhuisd uit Gezinsplan, components/Notice.tsx). */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { NoticeBar } from './NoticeBar'
import { NoticeContext, NoticeHostContext, type NoticeHost, type NoticeApi, type NoticeInput } from './useNotice'
import type { NoticeTone } from './NoticeBar'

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

/**
 * Eén melding: de weergave komt uit @binnenzak/ui (#14). Alleen te sluiten door de gebruiker
 * (WCAG 2.2.1). De live regions en het focusbeheer zitten in NoticeProvider.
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
  return <NoticeBar id={id} tone={tone} text={text} actions={[...(action ? [action] : []), ...(actions ?? [])]} onClose={onClose} />
}

/**
 * Plek van de meldingenzone in de paginastroom, onder de header (#134). Zonder deze plek staat de
 * zone bovenaan de pagina.
 */
export function NoticeSlot() {
  const host = useContext(NoticeHostContext)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const slot = ref.current
    if (!host || !slot) return
    return host.attach(slot)
  }, [host])
  return <div className="notice-slot" ref={ref} />
}

/**
 * `regionLabel`: de toegankelijke naam van de meldingenzone zodra er een melding staat. Het pakket
 * heeft geen eigen zinnen; de app geeft de tekst mee (B-07).
 */
export function NoticeProvider({ children, regionLabel }: { children: ReactNode; regionLabel: string }) {
  const [notices, setNotices] = useState<ShownNotice[]>([])
  const counter = useRef(0)
  const homeRef = useRef<HTMLDivElement>(null)
  const [element] = useState(() => Object.assign(document.createElement('div'), { className: 'notices-host' }))
  // Een server-render kent geen portals: daar (false) en bij de eerste client-render is er geen portal.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
  useLayoutEffect(() => {
    if (!element.parentElement) homeRef.current?.appendChild(element)
  }, [element, mounted])
  // Meerdere plekken kunnen tegelijk bestaan (de pagina en een open modaal venster): de laatst
  // aangemelde wint, en valt die weg, dan gaat de zone naar de vorige of naar huis.
  const slots = useRef<HTMLElement[]>([])
  const host = useMemo<NoticeHost>(
    () => ({
      attach: (slot) => {
        slots.current.push(slot)
        slot.appendChild(element)
        return () => {
          const wasActive = slots.current[slots.current.length - 1] === slot
          slots.current = slots.current.filter((s) => s !== slot)
          if (!wasActive) return
          const prev = slots.current[slots.current.length - 1]
          if (prev) prev.appendChild(element)
          else if (homeRef.current?.isConnected) homeRef.current.appendChild(element)
        }
      },
    }),
    [element],
  )
  const regionRef = useRef<HTMLElement>(null)

  const mainRef = useRef<HTMLDivElement>(null)
  // Het laatste element buiten de meldingen dat de focus had: daar keert de gebruiker naar terug
  // na het sluiten van de laatste melding (WCAG 2.4.3), in plaats van op <body> te belanden.
  const lastOutside = useRef<HTMLElement | null>(null)
  const pendingFocus = useRef<string | null>(null)
  const restoreFocus = useRef(false)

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
    // Pas na de commit herstellen (zie de effect hieronder): een `requestAnimationFrame` kan vóór
    // de render lopen, en dan krijgt een melding die net verdwijnt nog de focus.
    if (hadFocus) restoreFocus.current = true
  }, [dismiss])

  useEffect(() => {
    if (!restoreFocus.current) return
    restoreFocus.current = false
    // Een nieuwe melding die zelf de focus vraagt (notify met focus: true) in dezelfde batch, wint.
    if (pendingFocus.current) return
    const region = regionRef.current
    if (!region) return
    // Rechtstreeks in de effect, zonder requestAnimationFrame: de DOM is hier al bijgewerkt, en een
    // extra frame laat andere code intussen de focus verplaatsen.
    const next = region.querySelector<HTMLButtonElement>('.notice button')
    if (next) return next.focus()
    const origin = lastOutside.current
    if (origin && origin.isConnected && !origin.closest('[inert], [hidden]') && !(origin as HTMLButtonElement).disabled) {
      origin.focus()
      if (document.activeElement === origin) return
    }
    mainRef.current?.focus()
  }, [notices])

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
      <NoticeHostContext.Provider value={host}>
      {mounted && createPortal(
    <section
      className="notices"
      aria-label={notices.length > 0 ? regionLabel : undefined}
      aria-keyshortcuts={notices.length > 0 ? 'Alt+Shift+M' : undefined}
      ref={regionRef}
    >
      <div className="notices-live" role="status" aria-live="polite">
        {render(notices.filter((n) => n.tone !== 'error'))}
      </div>
      <div className="notices-live" role="alert" aria-live="assertive">
        {render(notices.filter((n) => n.tone === 'error'))}
      </div>
    </section>,
      element,
      )}
      {/*
        Meldingen staan in de paginaflow, onder de header (<NoticeSlot />, #134):
        - ze liggen nooit over een knop of veld, dus de focus raakt nooit verborgen (WCAG 2.4.11)
          en ze bedekken bij zoom of op een smal scherm geen inhoud (1.4.10);
        - ze staan vlak na de header in de DOM; van diep in het plan kom je er met Alt+Shift+M,
          of de oproeper zet de focus er zelf op (2.1.1).
        In de smalle weergave schuift de hele pagina; daar blijven ze sticky in beeld (zie app.css).
        Beide live regions staan er altijd, ook leeg, zodat een nieuwe melding wel wordt
        voorgelezen. Fouten onderbreken (assertive); info en waarschuwingen wachten (polite).
      */}
      <div className="notice-shell">
        {/* Alleen een benoemde landmark als er iets in staat: een lege "Meldingen" is ruis. */}
        <div className="notice-home" ref={homeRef} />
        {/* tabIndex -1: alleen een terugvalplek voor de focus na het sluiten van een melding. */}
        <div className="notice-main" ref={mainRef} tabIndex={-1}>
          {children}
        </div>
      </div>
      </NoticeHostContext.Provider>
    </NoticeContext.Provider>
  )
}
