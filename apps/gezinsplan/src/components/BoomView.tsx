/*
 * Weergave Boom (#159, docs/specs/weergaven.md §6.1): alleen lezen. Het kind bovenaan, de
 * hoofdonderdelen naast elkaar, de subonderdelen eronder. De DOM is een geneste lijst in
 * leesvolgorde; de verbindingslijnen zijn decoratief (`aria-hidden`). Per knooppunt alleen de
 * titel; de kleur is een rand en nooit het vlak achter tekst (WCAG 1.4.1, 1.4.3). Geen invoer en
 * geen netwerk: de foto komt als data-URL uit het model (isSafeImageDataUrl, ADR-0001).
 */
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { t } from '../i18n'
import { deriveViewModel, type ViewNode } from '../views/model'
import {
  BOOM_DOOS_PADDING_MM,
  BOOM_DOOS_RAND_MM,
  BOOM_KIND_MM,
  BOOM_KOLOMSPATIE_MM,
  BOOM_MARGE_MM,
  BOOM_MAX_KOLOMMEN,
  BOOM_MIN_KOLOM_PX,
  BOOM_NIVEAUSPATIE_MM,
  BOOM_SUBSPATIE_MM,
  BOOM_TEKST_PT,
} from '../views/boomMaat'
import type { ViewProps } from '../views/registry'
import { veiligeKleur } from './kleur'

/*
 * Boven deze breedte scrolt het vlak zelf (app.css: `.view-pane` is daaronder `overflow: visible`).
 * Alleen dan is het een tabstop: een vlak dat niet scrolt, hoeft het toetsenbord niet te vangen.
 */
const SCROLLVLAK_QUERY = '(min-width: 961px)'
const subscribeScrollvlak = (cb: () => void) => {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mq = window.matchMedia(SCROLLVLAK_QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const scrolltZelf = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(SCROLLVLAK_QUERY).matches

type BoomStijl = CSSProperties & Record<`--${string}`, string | number>

function Knoop({ node }: { node: ViewNode }) {
  const stijl: BoomStijl = { '--kleur': veiligeKleur(node.color) }
  return (
    <li className="boom-knoop" style={stijl}>
      <span className="boom-lijn" aria-hidden="true" />
      <div className="boom-doos">{node.title || t('reading.naamloos')}</div>
      {node.children.length > 0 && (
        <ol role="list" className="boom-niveau boom-sub">
          {node.children.map((c) => (
            <Knoop key={c.id} node={c} />
          ))}
        </ol>
      )}
    </li>
  )
}

export function BoomView({ plan }: ViewProps) {
  const model = useMemo(() => deriveViewModel(plan), [plan])
  const naam = model.person.name || t('weergaven.zonderNaam')
  const kolommen = Math.max(1, Math.min(model.nodes.length, BOOM_MAX_KOLOMMEN))
  const focusbaar = useSyncExternalStore(subscribeScrollvlak, scrolltZelf, () => false)
  // Verticale boom zodra de kolommen niet met hun minimumbreedte naast elkaar passen. Op papier
  // blijft het altijd de horizontale boom (app.css: de verticale regels gelden alleen op scherm).
  const wortel = useRef<HTMLOListElement>(null)
  const [vertikaal, setVertikaal] = useState(false)
  useLayoutEffect(() => {
    const el = wortel.current
    if (!el || kolommen < 2) return setVertikaal(false)
    const meet = () => {
      const breedte = el.clientWidth
      // Zonder opmaak (jsdom) is de breedte 0: dan niets afleiden.
      setVertikaal(breedte > 0 && breedte < kolommen * BOOM_MIN_KOLOM_PX)
    }
    meet()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(meet)
    ro.observe(el)
    return () => ro.disconnect()
  }, [kolommen])
  const stijl: BoomStijl = {
    '--boom-kolommen': kolommen,
    '--boom-marge': `${BOOM_MARGE_MM}mm`,
    '--boom-kolomspatie': `${BOOM_KOLOMSPATIE_MM}mm`,
    '--boom-padding': `${BOOM_DOOS_PADDING_MM}mm`,
    '--boom-rand': `${BOOM_DOOS_RAND_MM}mm`,
    '--boom-niveauspatie': `${BOOM_NIVEAUSPATIE_MM}mm`,
    '--boom-subspatie': `${BOOM_SUBSPATIE_MM}mm`,
    '--boom-kind': `${BOOM_KIND_MM}mm`,
    '--boom-tekst': `${BOOM_TEKST_PT}pt`,
  }
  return (
    <div
      className="view-pane"
      {...(focusbaar ? { role: 'region', tabIndex: 0, 'aria-label': t('weergaven.boom.vlak', { naam }) } : {})}
    >
      <div className={`boom${model.nodes.length <= BOOM_MAX_KOLOMMEN ? ' boom-een-rij' : ''}${vertikaal ? ' boom-vertikaal' : ''}`} style={stijl}>
        <ol ref={wortel} role="list" className="boom-wortel" aria-label={t('weergaven.boom.lijst', { naam })}>
          <li className="boom-kind">
            <div className="boom-persoon">
              {model.person.photo && <img className="boom-foto" src={model.person.photo} alt="" />}
              <span className="boom-naam">{naam}</span>
            </div>
            {model.nodes.length === 0 ? (
              <p className="boom-leeg">{t('weergaven.leeg')}</p>
            ) : (
              <>
                <span className="boom-lijn boom-stam" aria-hidden="true" />
                <ol role="list" className="boom-niveau boom-hoofd">
                  {model.nodes.map((n) => (
                    <Knoop key={n.id} node={n} />
                  ))}
                </ol>
              </>
            )}
          </li>
        </ol>
      </div>
    </div>
  )
}
