/*
 * Kiesscherm van de shell (#107 deel 1, shell.md §3). Twee keuzes: aanmelden met de organisatie
 * of gratis zonder account (B-10).
 *
 * - "Gratis" doet geen enkel netwerkverzoek: de keuze gaat via de instellingen-store, die in
 *   `shared` alleen in het geheugen schrijft (ADR-0001, ADR-0007).
 * - "Aanmelden" bestaat pas met SSO (#21). Tot dan `aria-disabled` en niet `disabled`: zo blijft de
 *   knop in de tabvolgorde en hoort een schermlezer waarom hij niet werkt ("binnenkort" als tekst,
 *   niet alleen visueel). Een klik doet niets; er is geen netwerkcode om te starten.
 * - Native <button>: Enter en Space komen van de browser.
 * - De naam van een knop is de hele zichtbare inhoud (titel, uitleg en "binnenkort"), niet alleen de
 *   titel: wie met spraak bedient, zegt wat hij ziet (WCAG 2.5.3, axe label-content-name-mismatch).
 */
import { useEffect, useRef } from 'react'
import { AppHeader } from '@binnenzak/ui'
import { t } from './i18n'

export interface KiesschermProps {
  onGratis: () => void
  /** Gedeeld toestel: de keuze wordt niet bewaard (shell.md §3.3). */
  shared?: boolean
  /**
   * Vaste tekst uit i18n na "Alles wissen" (nooit een databasenaam of foutboodschap, ADR-0001).
   * Waarom hier: de dialoog met de status verdwijnt samen met de launcher, dus de bevestiging moet
   * op het kiesscherm staan, anders hoort een schermlezer niet dat het wissen gelukt is (WCAG 4.1.3).
   */
  melding?: string
}

export function Kiesscherm({ onGratis, shared = false, melding }: KiesschermProps) {
  const titel = useRef<HTMLHeadingElement>(null)
  // Na het wissen viel de focus weg met de dialoog: zet ze op de titel (WCAG 2.4.3). Bij een
  // gewone eerste start niet: dan begint de focus bovenaan de pagina, zoals de browser het doet.
  useEffect(() => {
    if (melding) titel.current?.focus()
  }, [melding])
  return (
    <>
      <AppHeader name={t('shell.naam')} />
      <main className="shell-main kies">
        <h1 ref={titel} tabIndex={-1}>
          {t('shell.kies.titel')}
        </h1>
        {melding && (
          <p role="status" className="shell-shared">
            {melding}
          </p>
        )}
        {shared && <p className="shell-shared">{t('shell.kies.gedeeld')}</p>}
        <ul className="kies-keuzes" role="list">
          <li>
            <button
              type="button"
              className="kies-knop"
              data-keuze="organisatie"
              aria-disabled="true"
              // Bewust geen handler: tot #21 is er niets om te starten.
            >
              <span className="kies-naam">{t('shell.kies.organisatie')}</span>
              <span className="kies-uitleg">{t('shell.kies.organisatieUitleg')}</span>
              <span className="kies-status">{t('shell.kies.binnenkort')}</span>
            </button>
          </li>
          <li>
            <button
              type="button"
              className="kies-knop"
              data-keuze="gratis"
              onClick={onGratis}
            >
              <span className="kies-naam">{t('shell.kies.gratis')}</span>
              <span className="kies-uitleg">{t('shell.kies.gratisUitleg')}</span>
            </button>
          </li>
        </ul>
      </main>
    </>
  )
}
