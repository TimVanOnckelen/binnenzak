/*
 * Wat bij een toon hoort (spec §7.1): een naam en een pictogram (vorm), los van de kleur. De kleur
 * en het patroon staan in app.css onder de klasse `fase-<toon>`. Kleur is nooit de enige drager
 * (WCAG 1.4.1). De pictogrammen zijn lokale SVG-vormen met `aria-hidden`: de naam staat als tekst ernaast.
 */
import type { Toon } from '../format/types'
import { TOON_VORM } from './toonVormen'

export function ToonIcoon({ toon }: { toon: Toon }) {
  return (
    <svg className="toon-icoon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false" data-vorm={toon}>
      {TOON_VORM[toon]}
    </svg>
  )
}
