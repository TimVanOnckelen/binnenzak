import { Button, Checkbox } from '@binnenzak/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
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

export function Presentatie({ plan, onClose }: { plan: FamilyPlan; onClose: () => void }) {
  const [index, setIndex] = useState(0)
  const [size, setSize] = useState<(typeof SIZES)[number]>(2)
  const [toonGevoelig, setToonGevoelig] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const count = plan.aspects.length
  const last = Math.max(count - 1, 0)
  const current = Math.min(index, last)
  const aspect = plan.aspects[current]
  const go = (i: number) => setIndex(Math.min(Math.max(i, 0), last))

  // Focus erin bij het openen en terug naar de knop die de modus opende bij het sluiten (WCAG 2.4.3).
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    root.current?.focus()
    return () => opener?.focus?.()
  }, [])

  // Toetsenbord en presenter-clickers: die sturen meestal PageDown/PageUp, soms pijltjes of Spatie.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target instanceof Element ? e.target : null
      // Enter en Spatie horen bij een knop of selectie die focus heeft.
      const onControl = !!target?.closest('button, a, input, select, textarea, [role="button"]')
      let handled = true
      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
          setIndex(Math.min(current + 1, last))
          break
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
          setIndex(Math.max(current - 1, 0))
          break
        case ' ':
        case 'Enter':
          if (onControl) handled = false
          else setIndex(Math.min(current + 1, last))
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

  const naam = useMemo(() => (toonGevoelig ? plan.familyMember.name : ''), [toonGevoelig, plan.familyMember.name])

  return (
    <div
      ref={root}
      className={`presentatie pres-size-${size}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pres-kop"
      tabIndex={-1}
    >
      <header className="pres-bar">
        <p id="pres-kop" className="pres-kop">
          {t('presentatie.titel')}
          {naam ? ` · ${naam}` : ''}
        </p>
        <Checkbox label={t('presentatie.toonGevoelig')} checked={toonGevoelig} onChange={(e) => setToonGevoelig(e.target.checked)} />
        <Button aria-label={t('presentatie.kleinerLabel')} disabled={size === SIZES[0]} onClick={() => setSize((s) => Math.max(s - 1, 1) as typeof size)}>
          A−
        </Button>
        <Button aria-label={t('presentatie.groterLabel')} disabled={size === SIZES[SIZES.length - 1]} onClick={() => setSize((s) => Math.min(s + 1, 4) as typeof size)}>
          A+
        </Button>
        <Button variant="primary" onClick={onClose}>
          {t('presentatie.stoppen')}
        </Button>
      </header>
      <main className="pres-main">
        {aspect ? (
          <Slide key={aspect.id} aspect={aspect} toonAfbeeldingen={toonGevoelig} />
        ) : (
          <p className="pres-leeg">{t('presentatie.geenDomeinen')}</p>
        )}
      </main>
      <nav className="pres-nav" aria-label={t('presentatie.navigatie')}>
        <Button disabled={current === 0} onClick={() => go(current - 1)}>
          {t('presentatie.vorige')}
        </Button>
        <p className="pres-stap" role="status">
          {t('presentatie.stap', { nu: String(count ? current + 1 : 0), totaal: String(count) })}
        </p>
        <Button variant="primary" disabled={current >= last} onClick={() => go(current + 1)}>
          {t('presentatie.volgende')}
        </Button>
        <p className="pres-hint">{t('presentatie.toetsen')}</p>
      </nav>
    </div>
  )
}
