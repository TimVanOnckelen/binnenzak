/*
 * Het startscherm van Gezinsplan (#104, spec startscherm §1 tot en met §3, B-09).
 *
 * Een `main` met een `h1`; de keuzes zijn echte knoppen in de volgorde van de spec, de regels over
 * waar het plan staat zijn gewone tekst in een lijst. "Verder met je laatste plan" bestaat alleen
 * als er een bruikbare verwijzing is, en nooit op een gedeeld toestel (niet verborgen: niet in de
 * DOM). De titel staat alleen als zichtbare tekst in de knop: nooit in `title`, `aria-describedby`
 * of `document.title` (spec §2).
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Button, JasIllustration, StorageBadge } from '@binnenzak/ui'
import { getLocale, t } from '../i18n'
import type { LastPlan } from '../recentPlans'

/** Waar het plan staat; bepaalt welke drie regels er komen (spec §3). */
export type StorageKind = 'lokaal' | 'cloud' | 'gedeeld'

export interface StartScreenProps {
  storage: StorageKind
  /** Alleen voor `gedeeld`: de inactiviteitsduur in de tekst. */
  idleMinutes?: number
  /** Genegeerd bij `gedeeld`. */
  lastPlan: LastPlan | null
  /** Een niet-bruikbare verwijzing werd net weggehaald: zeg dat. */
  lastPlanGone?: boolean
  /**
   * De launcher gaf een plan door dat niet meer op dit toestel staat (#106, shell.md §2.3).
   * `weg`: melding en de keuze om de verwijzing te verwijderen; `verwijderd` of `mislukt`: het
   * resultaat van die keuze. Nooit een titel of ID in de tekst.
   */
  handoffGone?: 'weg' | 'verwijderd' | 'mislukt'
  onForgetHandoff?: () => void
  /** Nieuw en voorbeeld zijn uit (bv. licentie in alleen-lezen). */
  canCreate?: boolean
  /** "Terug naar je plan": alleen als er een plan open is. */
  onBack?: () => void
  onNew: () => void
  onOpen: () => void
  onExample: () => void
  onContinue: () => void
  onClearList: () => void
  /** Opent de privacyverklaring vanuit de opslagbadge. */
  onPrivacy?: () => void
}

const formatTimestamp = (iso: string) =>
  new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso))

/** De drie regels per soort, als aparte aanroepen zodat elke sleutel letterlijk in de code staat. */
function rules(storage: StorageKind, idleMinutes: number): string[] {
  if (storage === 'gedeeld') {
    return [
      t('start.regels.gedeeld.1'),
      t('start.regels.gedeeld.2'),
      t('start.regels.gedeeld.3', { duur: t('melding.minuten', { n: idleMinutes }) }),
    ]
  }
  if (storage === 'cloud') {
    return [t('start.regels.cloud.1'), t('start.regels.cloud.2'), t('start.regels.cloud.3')]
  }
  return [t('start.regels.lokaal.1'), t('start.regels.lokaal.2'), t('start.regels.lokaal.3')]
}

export function StartScreen({
  storage,
  idleMinutes = 15,
  lastPlan,
  lastPlanGone = false,
  handoffGone,
  onForgetHandoff,
  canCreate = true,
  onBack,
  onNew,
  onOpen,
  onExample,
  onContinue,
  onClearList,
  onPrivacy = () => {},
}: StartScreenProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  // WCAG 2.4.3: opent het scherm na een handeling (Bestand > Start, `onBack` bestaat dan), dan gaat
  // de focus naar de titel van de keuzes. Bij het laden van de pagina niet: de schermlezer leest
  // de pagina dan zelf voor en er verschijnt geen kader rond een titel.
  useEffect(() => {
    if (onBack) heading.current?.focus()
    // Alleen bij het openen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const shared = storage === 'gedeeld'
  const last = shared ? null : lastPlan
  const detail = last
    ? last.title
      ? t('start.verderDetail', { titel: last.title, tijdstip: formatTimestamp(last.at) })
      : t('start.verderDetailZonderTitel', { tijdstip: formatTimestamp(last.at) })
    : null

  // WCAG 2.4.3 en 2.4.11: "Verder" en "Lijst wissen" verdwijnen uit de DOM als de verwijzing weg
  // is (na wissen, of als het plan niet meer gevonden werd), vaak terwijl een van beide de focus
  // heeft. De browser zet de focus dan op <body> en een toetsenbord- of schermlezergebruiker
  // begint opnieuw bovenaan. Waarom de h1: die kondigt het scherm opnieuw aan, en een melding
  // "staat niet meer op dit toestel" (role=status) staat er meteen onder. Waarom alleen bij
  // <body>: heeft een andere knop de focus, dan blijft die staan. Waarom useLayoutEffect: vóór
  // de browser tekent, zodat de focus nooit zichtbaar wegvalt.
  const hadLast = useRef(last !== null)
  useLayoutEffect(() => {
    const had = hadLast.current
    hadLast.current = last !== null
    if (!had || last !== null) return
    const active = document.activeElement
    if (active === null || active === document.body) heading.current?.focus()
  }, [last])

  return (
    <main className="start" aria-labelledby="start-heading">
      <section className="start-panel" aria-label={t('start.paneel')}>
        <JasIllustration className="start-art" />
        <div className="start-pitch">
          <p className="start-label">{t('start.label')}</p>
          <h1 id="start-heading">{t('start.kop')}</h1>
          <p className="start-body">{t('start.uitleg')}</p>
        </div>
      </section>
      <div className="start-main">
        {onBack && (
          <Button variant="link" onClick={onBack} className="start-back">
            {t('start.terug')}
          </Button>
        )}
        <h2 id="start-title" ref={heading} tabIndex={-1} className="start-title">
          {t('start.titel')}
        </h2>
        {/* WCAG 4.1.3: de live region staat er altijd; alleen de tekst komt erbij, anders leest een schermlezer ze niet voor. */}
        <p className="start-gone" role="status">
          {handoffGone === 'weg'
            ? t('start.overdrachtWeg')
            : handoffGone === 'verwijderd'
              ? t('start.overdrachtVerwijderd')
              : handoffGone === 'mislukt'
                ? t('start.overdrachtVerwijderenMislukt')
                : lastPlanGone && !last
                  ? t('start.verderMislukt')
                  : ''}
        </p>
        {(handoffGone === 'weg' || handoffGone === 'mislukt') && onForgetHandoff && (
          <Button
            className="start-forget"
            onClick={() => {
              onForgetHandoff()
              // De knop verdwijnt: de focus naar de titel, niet naar <body> (WCAG 2.4.3).
              heading.current?.focus()
            }}
          >
            {t('start.overdrachtVerwijderen')}
          </Button>
        )}
        <div className="start-choices" role="group" aria-label={t('start.keuzes')}>
          <div className="start-primary">
            {last ? (
              <Button key="verder" variant="primary" className="start-choice" onClick={onContinue}>
                <span>{t('start.verder')}</span>
                <span className="start-detail">{detail}</span>
              </Button>
            ) : (
              <Button key="nieuw" variant="primary" className="start-choice" onClick={onNew} disabled={!canCreate}>
                {t('start.nieuw')}
              </Button>
            )}
          </div>
          <div className="start-more">
            {last && (
              <Button className="start-choice" onClick={onNew} disabled={!canCreate}>
                {t('start.nieuw')}
              </Button>
            )}
            <Button className="start-choice" onClick={onOpen}>
              {t('start.openen')}
            </Button>
            <Button className="start-choice" onClick={onExample} disabled={!canCreate}>
              {t('start.voorbeeld')}
            </Button>
            {/* Hier komen de sjablonen van de organisatie (#27, `start.sjablonen`). Nog niet actief: geen knop. */}
          </div>
        </div>
        {last && (
          <section className="start-recent" aria-labelledby="start-recent-title">
            <h3 id="start-recent-title">{t('start.eerder')}</h3>
            <Button variant="link-muted" onClick={onClearList}>
              {t('start.lijstWissen')}
            </Button>
          </section>
        )}
        <div className="start-opslag">
          <StorageBadge
            place={shared ? t('melding.badgeTabOnly') : t('melding.badgeDevice')}
            status={shared ? t('melding.badgeSharedStatus') : t('melding.badgeNotSaved')}
            state={shared ? 'shared' : 'pending'}
            title={t('storageBadge.erWordtNietsOnlineBewaard')}
            onClick={onPrivacy}
          />
          {shared ? (
            <section className="start-rules" aria-labelledby="start-rules-title">
              <h3 id="start-rules-title">{t('start.regels.titel')}</h3>
              <ul>
                {rules(storage, idleMinutes).map((regel) => (
                  <li key={regel}>{regel}</li>
                ))}
              </ul>
            </section>
          ) : (
            <p className="start-opslag-zin">{t('start.opslagZin')}</p>
          )}
        </div>
      </div>
    </main>
  )
}
