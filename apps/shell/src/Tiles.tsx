import { AppIcon } from '@binnenzak/ui'
import type { AppEntry } from './apps'
import { t } from './i18n'

/*
 * De tegels van de launcher (#106, shell.md §5.2).
 * - Beschikbaar: een gewone link naar het pad, in hetzelfde tabblad. Waarom geen target=_blank: in
 *   `shared` staat een latere aanmelding in sessionStorage, en die is per tabblad (shell.md §4.5).
 * - Binnenkort: geen link, geen knop en geen tabindex, dus niet focusbaar. Het woord "binnenkort"
 *   staat als gewone tekst in de DOM, zodat ook een schermlezer het voorleest. Geen netwerk.
 * Het pictogram is decoratief (aria-hidden via AppIcon): de naam staat als tekst in de teksttokens,
 * niet op de gekleurde vlakte.
 */
export function Tiles({ apps }: { apps: readonly AppEntry[] }) {
  return (
    // role=list: Safari leest een lijst met list-style: none anders niet als lijst voor.
    <ul className="tiles" role="list">
      {apps.map((app) => {
        const icon = (
          <span className="tile-icon" data-kleur={app.kleur}>
            <AppIcon icon={app.icoon} size={28} />
          </span>
        )
        return (
          <li key={app.id} className="tile" data-app={app.id}>
            {app.beschikbaar ? (
              <a className="tile-body tile-link" href={app.pad}>
                {icon}
                <span className="tile-name">{t(app.naamKey)}</span>
              </a>
            ) : (
              <div className="tile-body tile-soon">
                {icon}
                <span className="tile-name">{t(app.naamKey)}</span>
                <span className="tile-status">{t('shell.tegel.binnenkort')}</span>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
