/*
 * Weergave Kaarten (#160, docs/specs/weergaven.md §6.2): alleen lezen. Eén kaart per hoofdonderdeel
 * in plan-volgorde, met de kleur als bovenrand, de titel als kop, de volledige tekstblokken en de
 * subonderdelen als lijst in de kaart. Geen invoer, geen netwerk. De inhoud gaat via SafeHtml (#51).
 */
import { useMemo, type CSSProperties } from 'react'
import { t } from '../i18n'
import { deriveViewModel, type ViewBlock, type ViewNode } from '../views/model'
import type { ViewProps } from '../views/registry'
import { useScrollvlakProps } from './useScrollvlak'
import { SafeHtml } from './PlanPreview'
import { veiligeKleur } from './kleur'

const Blok = ({ blok }: { blok: ViewBlock }) => (
  <div className="kaart-blok">
    {blok.label && <strong className="kaart-label">{blok.label}</strong>}
    {blok.html && <SafeHtml html={blok.html} />}
  </div>
)

const stijl = (n: ViewNode) => ({ '--kleur': veiligeKleur(n.color) }) as CSSProperties

export function KaartenView({ plan, kaartPerBlad = false }: ViewProps) {
  const model = useMemo(() => deriveViewModel(plan), [plan])
  const naam = model.person.name || t('weergaven.zonderNaam')
  const vlak = useScrollvlakProps(t('weergaven.kaarten.vlak', { naam }))
  if (model.nodes.length === 0) {
    return (
      <div className="view-pane" {...vlak}>
        <p className="tabel-naam">{naam}</p>
        <p className="tabel-leeg">{t('weergaven.leeg')}</p>
      </div>
    )
  }
  return (
    <div className="view-pane" {...vlak}>
      <ul role="list" className={kaartPerBlad ? 'kaarten kaarten-eigen-blad' : 'kaarten'} aria-label={t('weergaven.kaarten.lijst', { naam })}>
        {model.nodes.map((n) => (
          <li key={n.id} className="kaart" style={stijl(n)}>
            <h2 className="kaart-kop">{n.title || t('reading.naamloos')}</h2>
            {n.blocks.map((b) => (
              <Blok key={b.id} blok={b} />
            ))}
            {n.children.length > 0 && (
              <ul role="list" className="kaart-subs">
                {n.children.map((s) => (
                  <li key={s.id} className="kaart-sub" style={stijl(s)}>
                    <h3 className="kaart-subkop">{s.title || t('reading.naamloos')}</h3>
                    {s.blocks.map((b) => (
                      <Blok key={b.id} blok={b} />
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
