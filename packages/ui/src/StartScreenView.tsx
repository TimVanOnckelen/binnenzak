/*
 * Het startscherm (#104, #174, spec startscherm §1 tot en met §3, B-09). Verhuisd uit Gezinsplan
 * (components/StartScreen.tsx); alle teksten komen van de app (het pakket heeft geen eigen zinnen).
 *
 * Een `main` met een `h1`; de keuzes zijn echte knoppen in de volgorde van de spec, de regels over
 * waar het plan staat zijn gewone tekst in een lijst. "Verder met je laatste plan" bestaat alleen
 * als de app een bruikbare verwijzing meegeeft (`last`), en nooit op een gedeeld toestel: dat dwingt
 * dit onderdeel zelf af, niet verborgen maar niet in de DOM (ADR-0007, spec startscherm §2). De titel staat alleen als zichtbare tekst in de
 * knop: nooit in `title`, `aria-describedby` of `document.title` (spec §2).
 */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Button } from './Button'
import { JasIllustration } from './JasIllustration'
import { StorageBadge } from './StorageBadgeView'

export interface StartScreenTexts {
  panel: string
  label: string
  heading: string
  intro: string
  back: string
  title: string
  handoffGone: string
  handoffRemoved: string
  handoffRemoveFailed: string
  handoffRemove: string
  continueFailed: string
  choices: string
  continue: string
  newPlan: string
  open: string
  example: string
  recent: string
  clearList: string
  badgeTabOnly: string
  badgeDevice: string
  badgeSharedStatus: string
  badgeNotSaved: string
  badgeTitle: string
  rulesTitle: string
  /** De zin onder de badge als het toestel niet gedeeld is. */
  storageSentence: string
  /** De regels over waar het plan staat, voor een gedeeld toestel. */
  rules: string[]
}

export interface StartScreenViewProps {
  /** Gedeeld toestel: andere badge en de regels in plaats van de opslagzin. */
  shared: boolean
  texts: StartScreenTexts
  /**
   * De verwijzing naar het laatste plan, met de uitleg die in de knop staat; null als er geen is.
   * Wordt genegeerd als `shared` true is.
   */
  last: { detail: string } | null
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
  /**
   * Extra acties van de app onder de keuzes (#178: passkey, diagnose). Waarom hier en niet naast
   * het scherm: StartScreenView is de `main` van de pagina, en een tweede `main` of losse knoppen
   * buiten een landmark zijn niet toegankelijk (WCAG 1.3.1).
   */
  children?: ReactNode
}

export function StartScreenView({
  shared,
  texts,
  last: lastProp,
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
  children,
}: StartScreenViewProps) {
  // Waarom hier en niet (alleen) in de app: op een gedeeld toestel mag de titel van het plan van
  // een vorige gebruiker (vaak een gezinsnaam) nooit in de DOM komen (ADR-0007, spec startscherm
  // §2). Dit onderdeel wordt door andere apps hergebruikt; een app die `last` vergeet te filteren,
  // mag dat lek niet kunnen veroorzaken.
  const last = shared ? null : lastProp
  const heading = useRef<HTMLHeadingElement>(null)
  // WCAG 2.4.3: opent het scherm na een handeling (Bestand > Start, `onBack` bestaat dan), dan gaat
  // de focus naar de titel van de keuzes. Bij het laden van de pagina niet: de schermlezer leest
  // de pagina dan zelf voor en er verschijnt geen kader rond een titel.
  useEffect(() => {
    if (onBack) heading.current?.focus()
    // Alleen bij het openen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
      <section className="start-panel" aria-label={texts.panel}>
        <JasIllustration className="start-art" />
        <div className="start-pitch">
          <p className="start-label">{texts.label}</p>
          <h1 id="start-heading">{texts.heading}</h1>
          <p className="start-body">{texts.intro}</p>
        </div>
      </section>
      <div className="start-main">
        {onBack && (
          <Button variant="link" onClick={onBack} className="start-back">
            {texts.back}
          </Button>
        )}
        <h2 id="start-title" ref={heading} tabIndex={-1} className="start-title">
          {texts.title}
        </h2>
        {/* WCAG 4.1.3: de live region staat er altijd; alleen de tekst komt erbij, anders leest een schermlezer ze niet voor. */}
        <p className="start-gone" role="status">
          {handoffGone === 'weg'
            ? texts.handoffGone
            : handoffGone === 'verwijderd'
              ? texts.handoffRemoved
              : handoffGone === 'mislukt'
                ? texts.handoffRemoveFailed
                : lastPlanGone && !last
                  ? texts.continueFailed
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
            {texts.handoffRemove}
          </Button>
        )}
        <div className="start-choices" role="group" aria-label={texts.choices}>
          <div className="start-primary">
            {last ? (
              <Button key="verder" variant="primary" className="start-choice" onClick={onContinue}>
                <span>{texts.continue}</span>
                <span className="start-detail">{last?.detail}</span>
              </Button>
            ) : (
              <Button key="nieuw" variant="primary" className="start-choice" onClick={onNew} disabled={!canCreate}>
                {texts.newPlan}
              </Button>
            )}
          </div>
          <div className="start-more">
            {last && (
              <Button className="start-choice" onClick={onNew} disabled={!canCreate}>
                {texts.newPlan}
              </Button>
            )}
            <Button className="start-choice" onClick={onOpen}>
              {texts.open}
            </Button>
            <Button className="start-choice" onClick={onExample} disabled={!canCreate}>
              {texts.example}
            </Button>
            {/* Hier komen de sjablonen van de organisatie (#27, `start.sjablonen`). Nog niet actief: geen knop. */}
          </div>
        </div>
        {last && (
          <section className="start-recent" aria-labelledby="start-recent-title">
            <h3 id="start-recent-title">{texts.recent}</h3>
            <Button variant="link-muted" onClick={onClearList}>
              {texts.clearList}
            </Button>
          </section>
        )}
        {children}
        <div className="start-opslag">
          <StorageBadge
            place={shared ? texts.badgeTabOnly : texts.badgeDevice}
            status={shared ? texts.badgeSharedStatus : texts.badgeNotSaved}
            state={shared ? 'shared' : 'pending'}
            title={texts.badgeTitle}
            onClick={onPrivacy}
          />
          {shared ? (
            <section className="start-rules" aria-labelledby="start-rules-title">
              <h3 id="start-rules-title">{texts.rulesTitle}</h3>
              <ul>
                {texts.rules.map((regel) => (
                  <li key={regel}>{regel}</li>
                ))}
              </ul>
            </section>
          ) : (
            <p className="start-opslag-zin">{texts.storageSentence}</p>
          )}
        </div>
      </div>
    </main>
  )
}
