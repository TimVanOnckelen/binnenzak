import { Button, Checkbox } from '@binnenzak/ui'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { t } from '../i18n'
import type { FamilyPlan, LifeAspect } from '../types'
import { isEmptyHtml } from '../model'
import { SafeHtml } from './PlanPreview'

/*
 * Presentatiemodus (#35, architectuur §6.4 laag 2): "samen kijken" in een overleg of gesprek.
 * Groot lettertype, rustige weergave, stap voor stap (één domein per scherm).
 *
 * Gevoelige velden zijn standaard verborgen en zitten dan niet in de DOM (niet alleen onzichtbaar,
 * want een scherm delen via Teams toont enkel wat zichtbaar is, maar een schermlezer of
 * "inspecteren" leest de rest wel): de naam van de jongere en alle afbeeldingen (foto's, QR-codes).
 * Het plan heeft geen eigen "gevoelig"-vlag; een bestandsformaatwijziging valt buiten dit issue.
 *
 * De rest van de app staat zolang de presentatie open is `inert` en onzichtbaar (App.tsx): zo zitten
 * de naam en de foto in de editor en het voorbeeld niet in de toegankelijkheidsboom en zijn ze niet
 * met Tab of de virtuele cursor van een schermlezer bereikbaar. aria-modal alleen volstaat daar niet.
 *
 * Privacy (ADR-0001): alleen lokale weergave. De keuze "toon naam en afbeeldingen" en het
 * lettertype staan in component-state: ze worden niet bewaard, ook niet in het plan, zodat een
 * volgende presentatie weer veilig start.
 */

/** Haalt alle afbeeldingen uit een stuk HTML. Het resultaat gaat daarna nog door de sanitizer in SafeHtml. */
function zonderAfbeeldingen(html: string): string {
  if (!/<(img|picture|svg|object|embed)\b/i.test(html)) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.body.querySelectorAll('img, picture, svg, object, embed').forEach((el) => el.remove())
  return doc.body.innerHTML
}

const SIZES = [1, 2, 3, 4] as const

function Slide({ aspect, toonAfbeeldingen, sub }: { aspect: LifeAspect; toonAfbeeldingen: boolean; sub?: boolean }) {
  const title = aspect.title || t('reading.naamloos')
  const html = (h: string) => (toonAfbeeldingen ? h : zonderAfbeeldingen(h))
  const empty = aspect.details.every((d) => isEmptyHtml(html(d.content))) && !aspect.subAspects?.length
  const Heading = sub ? 'h3' : 'h2'
  return (
    <section className={sub ? 'pres-sub' : 'pres-slide'} aria-label={title}>
      <Heading className="pres-title">{title}</Heading>
      {empty ? (
        <p className="pres-leeg">{t('reading.leeg')}</p>
      ) : (
        aspect.details.map((d) => (
          <div className="pres-point" key={d.id}>
            <SafeHtml html={html(d.content)} />
            {d.sections?.map((s) => (
              <div key={s.id}>
                <strong>{s.title}</strong>
                <SafeHtml html={html(s.content)} />
              </div>
            ))}
          </div>
        ))
      )}
      {!sub && aspect.subAspects?.map((s) => <Slide key={s.id} aspect={s} sub toonAfbeeldingen={toonAfbeeldingen} />)}
    </section>
  )
}

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/** Hoeveel er nog te scrollen valt in een richting (1 = omlaag, -1 = omhoog). De marge vangt afrondingen op. */
function ruimte(el: HTMLElement, richting: 1 | -1): boolean {
  return richting === 1 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 1
}

export function Presentatie({ plan, onClose }: { plan: FamilyPlan; onClose: () => void }) {
  const [index, setIndex] = useState(0)
  const [size, setSize] = useState<(typeof SIZES)[number]>(2)
  const [toonGevoelig, setToonGevoelig] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLElement>(null)
  const count = plan.aspects.length
  const last = Math.max(count - 1, 0)
  const current = Math.min(index, last)
  const aspect = plan.aspects[current]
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

  const naam = useMemo(() => (toonGevoelig ? plan.familyMember.name : ''), [toonGevoelig, plan.familyMember.name])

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
          {t('presentatie.titel')}
          {naam ? ` · ${naam}` : ''}
        </p>
        <Checkbox label={t('presentatie.toonGevoelig')} checked={toonGevoelig} onChange={(e) => setToonGevoelig(e.target.checked)} />
        <Button aria-label={t('presentatie.kleinerLabel')} aria-disabled={kleinste} onClick={() => setSize((s) => Math.max(s - 1, 1) as typeof size)}>
          A−
        </Button>
        <Button aria-label={t('presentatie.groterLabel')} aria-disabled={grootste} onClick={() => setSize((s) => Math.min(s + 1, 4) as typeof size)}>
          A+
        </Button>
        <Button variant="primary" onClick={onClose}>
          {t('presentatie.stoppen')}
        </Button>
      </header>
      {/* Focusbaar met een naam: zo kan een toetsenbordgebruiker ook door een lang domein scrollen (WCAG 2.1.1). */}
      <main ref={main} className="pres-main" tabIndex={0} aria-label={t('presentatie.inhoud')}>
        {aspect ? (
          <Slide key={aspect.id} aspect={aspect} toonAfbeeldingen={toonGevoelig} />
        ) : (
          <p className="pres-leeg">{t('presentatie.geenDomeinen')}</p>
        )}
      </main>
      <nav className="pres-nav" aria-label={t('presentatie.navigatie')}>
        <Button aria-disabled={current === 0} onClick={() => go(current - 1)}>
          {t('presentatie.vorige')}
        </Button>
        <p className="pres-stap" role="status">
          {t('presentatie.stap', { nu: String(count ? current + 1 : 0), totaal: String(count) })}
        </p>
        <Button variant="primary" aria-disabled={current >= last} onClick={() => go(current + 1)}>
          {t('presentatie.volgende')}
        </Button>
        <p className="pres-hint">{t('presentatie.toetsen')}</p>
      </nav>
    </div>
  )
}
