/*
 * Weergave Levenswiel (#160, docs/specs/weergaven.md §5): alleen lezen. Inline SVG, zonder externe
 * afbeelding, lettertype of dependency. Het kind staat in het midden, elk hoofdonderdeel is een
 * taartpunt met titel en doel. De SVG heeft role="img" en een naam; het volledige tekstalternatief
 * (titels, volledige doelen, subonderdelen) staat in een lijst in de pagina. Tekst komt in de SVG
 * alleen als tekstknooppunt, nooit als HTML. De tekstkleur is zwart of wit naar de vulkleur (4,5:1).
 * In het wiel staat alleen een nummer, of de titel als die zeker in de taartpunt past (smal scherm of
 * 5 of meer onderdelen: altijd nummers). Titel en doel staan altijd volledig in de lijst.
 */
import { useId, useMemo, useState, useSyncExternalStore } from 'react'
import { Button } from '@binnenzak/ui'
import { t } from '../i18n'
import { useIsPhone } from '../useIsPhone'
import { deriveViewModel, type ViewNode } from '../views/model'
import type { ViewProps } from '../views/registry'
import {
  R_BINNEN,
  R_BUITEN,
  WIEL_MAAT as MAAT,
  WIEL_MAX,
  WIEL_MID as MID,
  WIEL_SMAL_QUERY,
  WIEL_TITEL_MAX_ONDERDELEN,
  WIEL_VEILIG,
  nummerGrootte,
  regels,
  taartpunten,
  tekstKleur,
  tekstMidden,
  titelInPunt,
  type TitelInPunt,
  wielPunt as punt,
} from '../views/wielMaat'
import { useScrollvlakProps } from './useScrollvlak'
import { SafeHtml } from './PlanPreview'

/** Vulling van een taartpunt: de kleur van het onderdeel, of bij een ongeldige waarde een vaste veilige grijs. */
const vulling = (c: string): string => (/^#[0-9a-f]{6}$/i.test(c) ? c : WIEL_VEILIG)

const subscribeSmal = (cb: () => void) => {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mq = window.matchMedia(WIEL_SMAL_QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const smalSnapshot = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(WIEL_SMAL_QUERY).matches
const useIsSmal = (): boolean => useSyncExternalStore(subscribeSmal, smalSnapshot, () => false)
const f = (x: number) => Math.round(x * 100) / 100

function pad(begin: number, eind: number): string {
  if (eind - begin >= 360) {
    // Volledige ring: twee cirkels, met evenodd een gat in het midden.
    const c = (r: number) => `M${MID - r} ${MID}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`
    return c(R_BUITEN) + c(R_BINNEN)
  }
  const groot = eind - begin > 180 ? 1 : 0
  const [x1, y1] = punt(R_BUITEN, begin)
  const [x2, y2] = punt(R_BUITEN, eind)
  const [x3, y3] = punt(R_BINNEN, eind)
  const [x4, y4] = punt(R_BINNEN, begin)
  return `M${f(x1)} ${f(y1)}A${R_BUITEN} ${R_BUITEN} 0 ${groot} 1 ${f(x2)} ${f(y2)}L${f(x3)} ${f(y3)}A${R_BINNEN} ${R_BINNEN} 0 ${groot} 0 ${f(x4)} ${f(y4)}z`
}

function Tekst({ node, begin, eind, n, titel, nummer }: { node: ViewNode; begin: number; eind: number; n: number; titel?: TitelInPunt; nummer: number }) {
  const fill = tekstKleur(vulling(node.color))
  const [x, y] = tekstMidden(begin, eind, n)
  if (titel) {
    const hoogte = titel.grootte * 1.25
    const start = y - (titel.regels.length * hoogte) / 2 + hoogte * 0.8
    return (
      <text textAnchor="middle" fill={fill} fontSize={titel.grootte} fontWeight={700} fontFamily="inherit">
        {titel.regels.map((r, i) => (
          <tspan key={i} x={f(x)} y={f(start + i * hoogte)}>
            {r}
          </tspan>
        ))}
      </text>
    )
  }
  // Alleen het nummer; titel en volledig doel staan met hetzelfde nummer in de lijst.
  const grootte = nummerGrootte(n)
  return (
    <text x={f(x)} y={f(y + grootte * 0.35)} textAnchor="middle" fill={fill} fontSize={grootte} fontWeight={700} fontFamily="inherit">
      {nummer}
    </text>
  )
}

function Alternatief({ node, nummer }: { node: ViewNode; nummer?: number }) {
  return (
    <li className="wiel-alt-item">
      <strong>
        {nummer !== undefined ? `${nummer}. ` : ''}
        {node.title || t('reading.naamloos')}
      </strong>
      {node.goal ? (
        <div className="wiel-alt-doel">
          <span className="wiel-alt-label">{t('weergaven.wiel.doel')}: </span>
          <SafeHtml html={node.goal.html} />
        </div>
      ) : (
        <p className="wiel-alt-doel">{t('weergaven.wiel.geenDoel')}</p>
      )}
      {node.children.length > 0 && (
        <ul role="list" className="wiel-alt-subs">
          {node.children.map((c) => (
            <Alternatief key={c.id} node={c} />
          ))}
        </ul>
      )}
    </li>
  )
}

export function LevenswielView({ plan }: ViewProps) {
  const model = useMemo(() => deriveViewModel(plan), [plan])
  const telefoon = useIsPhone()
  const smal = useIsSmal()
  const [keuze, setKeuze] = useState<boolean | null>(null)
  const lijstId = useId()
  const naam = model.person.name || t('weergaven.zonderNaam')
  const vlak = useScrollvlakProps(t('weergaven.wiel.vlak', { naam }))
  const n = model.nodes.length

  if (n === 0) {
    return (
      <div className="view-pane" {...vlak}>
        <p className="tabel-naam">{naam}</p>
        <p className="tabel-leeg">{t('weergaven.leeg')}</p>
      </div>
    )
  }

  const teVeel = n > WIEL_MAX
  const punten = taartpunten(n)
  // Titels in het wiel alleen op een breed scherm met weinig onderdelen, en alleen als elke titel zeker past.
  const titels = !teVeel && !smal && n <= WIEL_TITEL_MAX_ONDERDELEN ? model.nodes.map((node, i) => titelInPunt(node.title || t('reading.naamloos'), punten[i].begin, punten[i].eind, n)) : []
  const metTitels = titels.length === n && titels.every((x) => x !== null)
  // Toont het wiel nummers, dan staat de lijst er altijd bij: dat is het tekstalternatief.
  const nummers = !teVeel && !metTitels
  const open = teVeel || nummers || (keuze ?? telefoon)
  const fotoR = R_BINNEN - 8
  const naamRegels = regels(naam, 12, 2)

  return (
    <div className="view-pane" {...vlak}>
      {nummers && <p className="wiel-melding">{t('weergaven.wiel.compact')}</p>}
      {metTitels && (
        <Button className="wiel-knop" aria-expanded={open} aria-controls={lijstId} onClick={() => setKeuze(!open)}>
          {t('weergaven.wiel.tekstKnop')}
        </Button>
      )}
      <div className="wiel">
        {teVeel ? (
          <p className="wiel-melding" role="status">
            {t('weergaven.wiel.teVeel', { max: WIEL_MAX })}
          </p>
        ) : (
          <svg className="wiel-svg" viewBox={`0 0 ${MAAT} ${MAAT}`} role="img" aria-label={t('weergaven.wiel.naam', { naam })} focusable="false">
            {model.nodes.map((node, i) => (
              <path
                key={node.id}
                d={pad(punten[i].begin, punten[i].eind)}
                fillRule="evenodd"
                fill={vulling(node.color)}
                style={{ stroke: 'var(--sheet-bg)' }}
                strokeWidth={3}
              />
            ))}
            {model.nodes.map((node, i) => (
              <Tekst key={`x${node.id}`} node={node} begin={punten[i].begin} eind={punten[i].eind} n={n} titel={metTitels ? (titels[i] ?? undefined) : undefined} nummer={i + 1} />
            ))}
            {model.person.photo ? (
              <>
                <clipPath id={`${lijstId}-foto`}>
                  <circle cx={MID} cy={MID} r={fotoR} />
                </clipPath>
                <image href={model.person.photo} x={MID - fotoR} y={MID - fotoR} width={2 * fotoR} height={2 * fotoR} clipPath={`url(#${lijstId}-foto)`} preserveAspectRatio="xMidYMid slice" />
              </>
            ) : (
              <text textAnchor="middle" fontSize={15} fontWeight={700} style={{ fill: 'var(--sheet-ink)' }}>
                {naamRegels.map((r, i) => (
                  <tspan key={i} x={MID} y={MID + (i - (naamRegels.length - 1) / 2) * 19 + 5}>
                    {r}
                  </tspan>
                ))}
              </text>
            )}
          </svg>
        )}
        <ul id={lijstId} role="list" className="wiel-alt" hidden={!open} aria-label={t('weergaven.wiel.tekst')}>
          {model.nodes.map((node, i) => (
            <Alternatief key={node.id} node={node} nummer={nummers ? i + 1 : undefined} />
          ))}
        </ul>
      </div>
    </div>
  )
}
