import { AppIcon } from '@binnenzak/ui'
import type { AppEntry } from './apps'
import { t } from './i18n'
import type { AppStatus } from './session/index'

/*
 * De tegels van de launcher (#106, #107, shell.md §5.2).
 * - Beschikbaar en actief: een gewone link naar het pad, in hetzelfde tabblad. Waarom geen
 *   target=_blank: in `shared` staat een latere aanmelding in sessionStorage, en die is per tabblad
 *   (shell.md §4.5).
 * - Binnenkort, of niet in het abonnement: geen link, geen knop en geen tabindex, dus niet
 *   focusbaar. De status staat als gewone tekst in de DOM, zodat ook een schermlezer ze voorleest.
 *   Geen netwerk.
 * - "Niet in het abonnement" is gemak, geen afdwinging (ADR-0005): wie /gezinsplan/ toch opent,
 *   krijgt de alleen-lezen van de app zelf.
 * Het pictogram is decoratief (aria-hidden via AppIcon): de naam staat als tekst in de teksttokens,
 * niet op de gekleurde vlakte.
 */
export interface TilesProps {
  apps: readonly AppEntry[]
  /** De licentiestatus per app (session/appStatus.ts). Zonder: alles actief (gratis, B-10). */
  status?: (app: AppEntry) => AppStatus
  /**
   * Organisatie zonder geldige (of met een verlopen) licentie: de app opent in alleen-lezen.
   * Waarom op de tegel en niet alleen in de kop: een actieve tegel naast een kop "alleen lezen"
   * spreekt zichzelf anders tegen. De tegel blijft een link, want openen en exporteren mogen (B-39).
   */
  alleenLezen?: boolean
}

export function Tiles({ apps, status = () => 'actief', alleenLezen = false }: TilesProps) {
  return (
    // role=list: Safari leest een lijst met list-style: none anders niet als lijst voor.
    <ul className="tiles" role="list">
      {apps.map((app) => {
        const icon = (
          <span className="tile-icon" data-kleur={app.kleur}>
            <AppIcon icon={app.icoon} size={28} />
          </span>
        )
        const melding = !app.beschikbaar
          ? t('shell.tegel.binnenkort')
          : status(app) === 'niet-in-abonnement'
            ? t('shell.tegel.nietInAbonnement')
            : null
        return (
          <li key={app.id} className="tile" data-app={app.id}>
            {melding === null ? (
              <a className="tile-body tile-link" href={app.pad}>
                {icon}
                <span className="tile-name">{t(app.naamKey)}</span>
                {/* In de link, zodat een schermlezer het bij de naam van de tegel voorleest. */}
                {alleenLezen && <span className="tile-status">{t('shell.tegel.alleenLezen')}</span>}
              </a>
            ) : (
              <div className="tile-body tile-soon">
                {icon}
                <span className="tile-name">{t(app.naamKey)}</span>
                <span className="tile-status">{melding}</span>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
