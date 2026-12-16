/*
 * Weergave Boom (#159, docs/specs/weergaven.md §6.1): alleen lezen. Het kind bovenaan, de
 * hoofdonderdelen naast elkaar, de subonderdelen eronder. De DOM is een geneste lijst in
 * leesvolgorde; de verbindingslijnen zijn decoratief (`aria-hidden`). Per knooppunt alleen de
 * titel; de kleur is een rand en nooit het vlak achter tekst (WCAG 1.4.1, 1.4.3). Geen invoer en
 * geen netwerk: de foto komt als data-URL uit het model (isSafeImageDataUrl, ADR-0001).
 */
import { useMemo, type CSSProperties } from 'react'
import { t } from '../i18n'
import { deriveViewModel, type ViewNode } from '../views/model'
import {
  BOOM_DOOS_PADDING_MM,
  BOOM_DOOS_RAND_MM,
  BOOM_KIND_MM,
  BOOM_KOLOMSPATIE_MM,
  BOOM_MARGE_MM,
  BOOM_MAX_KOLOMMEN,
  BOOM_NIVEAUSPATIE_MM,
  BOOM_SUBSPATIE_MM,
  BOOM_TEKST_PT,
} from '../views/boomMaat'
import type { ViewProps } from '../views/registry'
import { veiligeKleur } from './kleur'

type BoomStijl = CSSProperties & Record<`--${string}`, string | number>

function Knoop({ node }: { node: ViewNode }) {
  const stijl: BoomStijl = { '--kleur': veiligeKleur(node.color) }
  return (
    <li className="boom-knoop" style={stijl}>
      <span className="boom-lijn" aria-hidden="true" />
      <div className="boom-doos">{node.title || t('reading.naamloos')}</div>
      {node.children.length > 0 && (
        <ol className="boom-niveau boom-sub">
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
    <div className="view-pane">
      <div className={`boom${model.nodes.length <= BOOM_MAX_KOLOMMEN ? ' boom-een-rij' : ''}`} style={stijl}>
        <ol className="boom-wortel" aria-label={t('weergaven.boom.lijst', { naam })}>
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
                <ol className="boom-niveau boom-hoofd">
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
