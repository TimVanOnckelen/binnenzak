import { PresentationFrame } from '@binnenzak/ui'
import { t } from '../i18n'
import type { FamilyPlan, LifeAspect } from '../types'
import { isEmptyHtml } from '../model'
import { SafeHtml } from './PlanPreview'

/*
 * Presentatiemodus (#35, architectuur §6.4 laag 2): "samen kijken" in een overleg of gesprek.
 * Het kader (toetsenbord, touch, focus, lettergrootte) staat sinds #174 in @binnenzak/ui
 * (PresentationFrame); hier staat wat bij Gezinsplan hoort: de domeinen als stappen en wat gevoelig is.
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
  return (
    <PresentationFrame
      count={plan.aspects.length}
      onClose={onClose}
      sensitiveTitle={plan.familyMember.name}
      texts={{
        title: t('presentatie.titel'),
        showSensitive: t('presentatie.toonGevoelig'),
        smallerLabel: t('presentatie.kleinerLabel'),
        largerLabel: t('presentatie.groterLabel'),
        stop: t('presentatie.stoppen'),
        content: t('presentatie.inhoud'),
        empty: t('presentatie.geenDomeinen'),
        navigation: t('presentatie.navigatie'),
        previous: t('presentatie.vorige'),
        next: t('presentatie.volgende'),
        step: (nu, totaal) => t('presentatie.stap', { nu: String(nu), totaal: String(totaal) }),
        keys: t('presentatie.toetsen'),
      }}
      renderStep={(i, toonGevoelig) => {
        const aspect = plan.aspects[i]
        return aspect ? <Slide key={aspect.id} aspect={aspect} toonAfbeeldingen={toonGevoelig} /> : null
      }}
    />
  )
}
