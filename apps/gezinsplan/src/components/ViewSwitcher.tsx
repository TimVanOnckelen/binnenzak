/*
 * Weergavekeuze boven het afdrukvoorbeeld (#158, spec weergaven.md §7).
 *
 * Toegankelijkheid (B-09, WCAG 2.2 AA): een groep met een eigen naam ("Toon het plan als"), zodat
 * een schermlezer ze onderscheidt van de navigatie Overzicht / Stap voor stap. Gewone knoppen met
 * `aria-pressed`, zoals die navigatie: elke knop is een tabstop en Enter en Spatie werken native.
 * Waarom geen tablist of radiogroep met pijltjes: dat vraagt eigen toetsenlogica voor vijf knoppen,
 * en het patroon van de bestaande knoppen is voor gebruikers al bekend.
 *
 * Privacy (ADR-0001, ADR-0007): de groep bewaart zelf niets. Ze geeft de keuze door; App beslist of
 * die in het plan komt (setView) of alleen op het scherm blijft (alleen-lezen).
 */
import { Button } from '@binnenzak/ui'
import { t } from '../i18n'
import { resolveView, type ViewDefinition, type ViewKey } from '../views/registry'

export interface ViewSwitcherProps {
  /** Het register: elke weergave hierin wordt een knop. */
  views: readonly ViewDefinition[]
  /** De getoonde weergave. Een waarde die niet in `views` staat, toont de mindmap als gekozen. */
  value: ViewKey
  onChange: (key: ViewKey) => void
}

export function ViewSwitcher({ views, value, onChange }: ViewSwitcherProps) {
  // Met één weergave valt er niets te kiezen: geen lege groep op het scherm (spec §7).
  if (views.length < 2) return null
  const shown = resolveView(value, views)
  return (
    <div className="view-switch" role="group" aria-label={t('weergaven.keuze')}>
      {views.map((v) => (
        <Button
          key={v.key}
          variant="bare"
          aria-pressed={v.key === shown}
          onClick={() => {
            if (v.key !== shown) onChange(v.key)
          }}
        >
          {t(v.labelKey)}
        </Button>
      ))}
    </div>
  )
}
