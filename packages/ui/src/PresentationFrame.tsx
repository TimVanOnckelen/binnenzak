/*
 * Presentatiekader: "samen kijken" in een overleg of gesprek (#35, #174, architectuur §6.4 laag 2).
 * Verhuisd uit Gezinsplan (components/Presentatie.tsx). Groot lettertype, rustig, stap voor stap.
 * Het kader kent geen plan: de app levert het aantal stappen en de inhoud van een stap, en alle
 * teksten (het pakket heeft geen eigen zinnen, B-07).
 *
 * Bediening: toetsenbord en presenter-clickers (pijlen, PageUp/PageDown, Spatie, Home/End, Esc) en
 * touch (veeg, plus grote knoppen). Focus erin bij het openen, terug naar de opener bij het sluiten,
 * Tab blijft binnen het kader (WCAG 2.4.3).
 *
 * Gevoelige velden zijn standaard verborgen en zitten dan niet in de DOM (niet alleen onzichtbaar,
 * want een scherm delen via Teams toont enkel wat zichtbaar is, maar een schermlezer of
 * "inspecteren" leest de rest wel). Wat gevoelig is, bepaalt de app in `renderStep`.
 *
 * De rest van de app staat zolang het kader open is `inert` en onzichtbaar (door de app): zo zijn
 * ze niet met Tab of de virtuele cursor van een schermlezer bereikbaar.
 *
 * Privacy (ADR-0001): alleen lokale weergave. De keuze "toon gevoelige velden" en het lettertype
 * staan in component-state en worden niet bewaard, zodat een volgende presentatie veilig start.
 */
import { Fragment, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type TouchEvent as ReactTouchEvent } from 'react'
import { Button } from './Button'
import { Checkbox } from './Checkbox'

const SIZES = [1, 2, 3, 4] as const

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/** Hoeveel er nog te scrollen valt in een richting (1 = omlaag, -1 = omhoog). De marge vangt afrondingen op. */
function ruimte(el: HTMLElement, richting: 1 | -1): boolean {
  return richting === 1 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 1
}

export interface PresentationFrameTexts {
  title: string
  showSensitive: string
  smallerLabel: string
  largerLabel: string
  stop: string
  content: string
  /** Wat er staat als er niets te tonen is. */
  empty: string
  navigation: string
  previous: string
  next: string
  /** "Stap x van y". */
  step: (current: number, total: number) => string
  /** Uitleg van de toetsen. */
  keys: string
}

export interface PresentationFrameProps {
  /** Het aantal stappen (bij Gezinsplan: domeinen). */
  count: number
  texts: PresentationFrameTexts
  onClose: () => void
  /**
   * De inhoud van een stap. `showSensitive` is de keuze van de gebruiker "toon naam en afbeeldingen"; wat
   * gevoelig is, moet de app dan echt uit de DOM laten (niet alleen verbergen).
   */
  renderStep: (index: number, showSensitive: boolean) => ReactNode
  /** Gevoelige tekst in de kop (bv. een naam); alleen aanwezig als de gebruiker gevoelige velden toont. */
  sensitiveTitle?: string
}

/** Zoveel pixels horizontaal sleep je minstens om te bladeren, en meer horizontaal dan verticaal. */
const SWIPE_MIN = 60

export function PresentationFrame({ count, texts, onClose, renderStep, sensitiveTitle }: PresentationFrameProps) {
  const [index, setIndex] = useState(0)
  const [size, setSize] = useState<(typeof SIZES)[number]>(2)
  const [toonGevoelig, setToonGevoelig] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLElement>(null)
  const last = Math.max(count - 1, 0)
  const current = Math.min(index, last)
  const go = (i: number) => setIndex(Math.min(Math.max(i, 0), last))
  const kleinste = size === SIZES[0]
  const grootste = size === SIZES[SIZES.length - 1]

  // Focus erin bij het openen en terug naar de knop die de modus opende bij het sluiten (WCAG 2.4.3).
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    root.current?.focus()
    return () => opener?.focus?.()
  }, [])

  // Een nieuw domein begint bovenaan, anders zou je midden in de tekst van het volgende domein landen.
  useEffect(() => {
    if (main.current) main.current.scrollTop = 0
  }, [current])

  /*
   * Toetsenbord en presenter-clickers: die sturen meestal PageDown/PageUp, soms pijltjes of Spatie.
   * Waarom omhoog/omlaag eerst scrollen: bij een groot lettertype past een domein niet altijd op één
   * scherm. Zonder dat stuk zou de rest van de tekst alleen met een muis leesbaar zijn (WCAG 2.1.1).
   * Een clicker scrolt zo eerst door een lang domein en bladert pas aan het einde verder.
   * Links/rechts bladeren altijd, voor wie meteen naar een ander domein wil.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target instanceof Element ? e.target : null
      // Waarom: een modale dialoog bovenop de presentatie (bv. de inactiviteitswaarschuwing in de modus
      // `shared`, ADR-0007) moet zelf Escape en de pijltjes krijgen. Anders stopt Escape de presentatie
      // in plaats van "verder werken", en bladert een clicker onzichtbaar door (review #35).
      if (document.querySelector('dialog[open]')) return
      if (target && target !== document.body && !root.current?.contains(target)) return
      // Enter en Spatie horen bij een knop of selectie die focus heeft.
      const onControl = !!target?.closest('button, a, input, select, textarea, [role="button"]')
      const el = main.current
      const scrollOf = (richting: 1 | -1, stap: number) => {
        if (el && ruimte(el, richting)) el.scrollTop += richting * stap
        else setIndex(richting === 1 ? Math.min(current + 1, last) : Math.max(current - 1, 0))
      }
      const regel = el ? (parseFloat(getComputedStyle(el).fontSize) || 28) * 3 : 0
      const pagina = el ? Math.max(el.clientHeight * 0.85, regel) : 0
      let handled = true
      switch (e.key) {
        case 'ArrowRight':
          setIndex(Math.min(current + 1, last))
          break
        case 'ArrowLeft':
          setIndex(Math.max(current - 1, 0))
          break
        case 'ArrowDown':
          scrollOf(1, regel)
          break
        case 'ArrowUp':
          scrollOf(-1, regel)
          break
        case 'PageDown':
          scrollOf(1, pagina)
          break
        case 'PageUp':
          scrollOf(-1, pagina)
          break
        case ' ':
        case 'Enter':
          if (onControl) handled = false
          else scrollOf(e.shiftKey ? -1 : 1, pagina)
          break
        case 'Home':
          setIndex(0)
          break
        case 'End':
          setIndex(last)
          break
        case 'Escape':
          onClose()
          break
        default:
          handled = false
      }
      if (handled) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current, last, onClose])

  /*
   * Focusval (WCAG 2.4.3): Tab blijft binnen de presentatie. De achtergrond is ook inert (App.tsx),
   * maar zonder val zou de focus via de adresbalk of een melding toch buiten de dialoog belanden.
   */
  const trapTab = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !root.current) return
    const items = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !(el as HTMLButtonElement).disabled)
    if (!items.length) return
    const first = items[0]
    const lastItem = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === root.current)) {
      e.preventDefault()
      lastItem.focus()
    } else if (!e.shiftKey && active === lastItem) {
      e.preventDefault()
      first.focus()
    }
  }

  const naam = toonGevoelig ? (sensitiveTitle ?? '') : ''
  const swipeFrom = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (e: ReactTouchEvent) => {
    const p = e.touches[0]
    swipeFrom.current = p ? { x: p.clientX, y: p.clientY } : null
  }
  // Touch: veeg naar links voor de volgende stap, naar rechts voor de vorige. De knoppen blijven bestaan.
  const onTouchEnd = (e: ReactTouchEvent) => {
    const from = swipeFrom.current
    const p = e.changedTouches[0]
    swipeFrom.current = null
    if (!from || !p) return
    const dx = p.clientX - from.x
    const dy = p.clientY - from.y
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return
    go(current + (dx < 0 ? 1 : -1))
  }

  /*
   * Grensknoppen krijgen aria-disabled en geen disabled: een knop die focus heeft en uitgeschakeld
   * wordt, verliest de focus naar <body> (WCAG 2.4.3). De handlers begrenzen zelf, dus een klik doet dan niets.
   */
  return (
    <div
      ref={root}
      className={`presentatie pres-size-${size}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pres-kop"
      tabIndex={-1}
      onKeyDown={trapTab}
    >
      <header className="pres-bar">
        <p id="pres-kop" className="pres-kop">
          {texts.title}
          {naam ? ` · ${naam}` : ''}
        </p>
        <Checkbox label={texts.showSensitive} checked={toonGevoelig} onChange={(e) => setToonGevoelig(e.target.checked)} />
        <Button aria-label={texts.smallerLabel} aria-disabled={kleinste} onClick={() => setSize((s) => Math.max(s - 1, 1) as typeof size)}>
          A−
        </Button>
        <Button aria-label={texts.largerLabel} aria-disabled={grootste} onClick={() => setSize((s) => Math.min(s + 1, 4) as typeof size)}>
          A+
        </Button>
        <Button variant="primary" onClick={onClose}>
          {texts.stop}
        </Button>
      </header>
      {/* Focusbaar met een naam: zo kan een toetsenbordgebruiker ook door een lang domein scrollen (WCAG 2.1.1). */}
      <main
        ref={main}
        className="pres-main"
        tabIndex={0}
        aria-label={texts.content}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {count > 0 ? <Fragment key={current}>{renderStep(current, toonGevoelig)}</Fragment> : <p className="pres-leeg">{texts.empty}</p>}
      </main>
      <nav className="pres-nav" aria-label={texts.navigation}>
        <Button aria-disabled={current === 0} onClick={() => go(current - 1)}>
          {texts.previous}
        </Button>
        <p className="pres-stap" role="status">
          {texts.step(count ? current + 1 : 0, count)}
        </p>
        <Button variant="primary" aria-disabled={current >= last} onClick={() => go(current + 1)}>
          {texts.next}
        </Button>
        <p className="pres-hint">{texts.keys}</p>
      </nav>
    </div>
  )
}
