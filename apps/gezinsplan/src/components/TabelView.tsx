/*
 * Weergave Tabel (#159, docs/specs/weergaven.md §4): alleen lezen. Een echte tabel met een
 * <caption>, kolomkoppen (scope="col") en rijkoppen (scope="row"): één kolom per label, één rij
 * per onderdeel, subonderdelen eronder met visueel verborgen tekst die het bovenliggende
 * onderdeel noemt. De tabel zit in een scrollvlak dat met Tab bereikbaar is, zodat de pagina
 * zelf nooit horizontaal scrolt (B-06, 360 px). De inhoud gaat via SafeHtml (#51).
 */
import { useId, useMemo, type CSSProperties } from 'react'
import { t } from '../i18n'
import { deriveTable, deriveViewModel, type ViewBlock } from '../views/model'
import type { ViewProps } from '../views/registry'
import { SafeHtml } from './PlanPreview'
import { veiligeKleur } from './kleur'

const Cel = ({ blocks }: { blocks: ViewBlock[] }) => (
  <td>
    {blocks.map((b) => (
      <div key={b.id} className="tabel-blok">
        <SafeHtml html={b.html} />
      </div>
    ))}
  </td>
)

export function TabelView({ plan }: ViewProps) {
  const captionId = useId()
  const { model, tabel } = useMemo(() => {
    const m = deriveViewModel(plan)
    return { model: m, tabel: deriveTable(m) }
  }, [plan])
  const naam = model.person.name || t('weergaven.zonderNaam')
  const titel = (s: string) => s || t('reading.naamloos')

  if (tabel.rows.length === 0) {
    return (
      <div className="view-pane">
        <p className="tabel-naam">{naam}</p>
        <p className="tabel-leeg">{t('weergaven.leeg')}</p>
      </div>
    )
  }

  const ouderTitel = (parentId: string | null) => {
    const ouder = model.nodes.find((n) => n.id === parentId)
    return titel(ouder?.title ?? '')
  }

  return (
    <div className="view-pane">
      <div className="tabel-scroll" role="region" tabIndex={0} aria-labelledby={captionId}>
        <table className="tabel">
          <caption id={captionId}>{t('weergaven.tabel.caption', { naam })}</caption>
          <thead>
            <tr>
              <th scope="col">{t('weergaven.tabel.onderdeel')}</th>
              {tabel.columns.map((c) => (
                <th scope="col" key={c.key}>
                  {c.label}
                </th>
              ))}
              {tabel.hasOther && <th scope="col">{t('weergaven.tabel.andere')}</th>}
            </tr>
          </thead>
          <tbody>
            {tabel.rows.map((r) => {
              const stijl = { '--kleur': veiligeKleur(r.node.color) } as CSSProperties
              return (
                <tr key={r.node.id} className={r.parentId ? 'tabel-sub' : undefined}>
                  <th scope="row" style={stijl}>
                    {r.parentId && <span className="sr-only">{t('weergaven.tabel.subonderdeelVan', { titel: ouderTitel(r.parentId) })}: </span>}
                    {titel(r.node.title)}
                  </th>
                  {r.cells.map((blocks, i) => (
                    <Cel key={tabel.columns[i].key} blocks={blocks} />
                  ))}
                  {tabel.hasOther && <Cel blocks={r.other} />}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
