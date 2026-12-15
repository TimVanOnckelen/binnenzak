import { useId, useState } from 'react'
import { NoticeBar } from './NoticeBar'

/** Staffelstatus zoals de licentie-API ze geeft (`GET /v1/tenant`, B-29). */
export type TierSummaryStatus = 'binnen' | 'overschreden' | 'zwaar-overschreden' | 'onbekend'

/** Alle teksten komen van de app (i18n, B-07); dit pakket heeft geen eigen zinnen. */
export interface TierSummaryTexts {
  heading: string
  tier: string
  limit: string
  active: string
  status: string
  /** Voor een staffel buiten de vaste tabel (grens null). */
  noLimit: string
  statusText: Record<TierSummaryStatus, string>
  /** De melding bij een overschrijding, bv. "Niemand wordt geblokkeerd. De staffel wordt aangepast bij de verlenging." */
  notice: string
  noticeClose: string
}

/**
 * Overzicht van de staffel voor de beheerder (#20, AC 3). Alleen de weergave: de app haalt de
 * cijfers op (`GET /v1/tenant`, #25) en geeft de teksten mee.
 *
 * - De status staat altijd in woorden; kleur is alleen een extra signaal (WCAG 1.4.1).
 * - Bij een overschrijding een NoticeBar die zegt dat niemand geblokkeerd wordt (B-11): een
 *   beheerder mag niet denken dat collega's buitengesloten worden. Alleen de beheerder ziet dit;
 *   begeleiders krijgen geen staffelmelding (ADR-0013 alternatief C).
 * - De melding staat er al bij het tonen van het overzicht, dus geen live region nodig; sluiten
 *   kan met de knop of met Escape (NoticeBar).
 */
export function TierSummaryView({
  texts,
  tier,
  limit,
  active,
  status,
}: {
  texts: TierSummaryTexts
  tier: string
  limit: number | null
  active: number
  status: TierSummaryStatus
}) {
  const headingId = useId()
  // Gesloten voor welke status: wordt de status erger (of opnieuw overschreden), dan komt de melding terug.
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)
  const over = status === 'overschreden' || status === 'zwaar-overschreden'
  return (
    <section className="tier-summary" aria-labelledby={headingId}>
      <h2 id={headingId} className="tier-summary-heading">
        {texts.heading}
      </h2>
      <dl className="tier-summary-list">
        <div>
          <dt>{texts.tier}</dt>
          <dd>{tier}</dd>
        </div>
        <div>
          <dt>{texts.limit}</dt>
          <dd>{limit === null ? texts.noLimit : String(limit)}</dd>
        </div>
        <div>
          <dt>{texts.active}</dt>
          <dd>{String(active)}</dd>
        </div>
        <div>
          <dt>{texts.status}</dt>
          <dd className="tier-summary-status" data-status={status}>
            {texts.statusText[status]}
          </dd>
        </div>
      </dl>
      {over && dismissedFor !== status && <NoticeBar tone="warning" text={texts.notice} closeLabel={texts.noticeClose} onClose={() => setDismissedFor(status)} />}
    </section>
  )
}
