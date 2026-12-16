/*
 * Recente plannen in Gezinsplan (#104, spec startscherm §4 en §5.4, ADR-0015).
 *
 * De lijst zelf (id, app, soort, sleutel, tijdstip) staat in @binnenzak/core en bevat nooit een
 * titel. Hier zit alleen wat de app erbovenop doet: onthouden welk plan open werd, en kiezen welke
 * verwijzing "Verder met je laatste plan" mag tonen. In de modus `shared` doet de lijst niets.
 */
import { findLastPlan, type LastPlan, type PeekResult } from '@binnenzak/core'
import { useRecentPlans as useUiRecentPlans, type RecentPlans } from '@binnenzak/ui'
import { APP_ID } from './format/gezinsplan'

// Sinds #172 in @binnenzak/core (recentLast.ts), zodat elke app dezelfde regel volgt.
export { findLastPlan, type LastPlan, type PeekResult }

/*
 * De hook zelf staat sinds #172 in @binnenzak/ui (sessie/useRecentPlans.ts): ook die schrijft en
 * leest niets in `shared`, en stopt meteen als het tabblad tijdens de sessie `shared` wordt.
 */
export type { RecentPlans } from '@binnenzak/ui'

export const useRecentPlans = (shared: boolean): RecentPlans => useUiRecentPlans({ app: APP_ID, shared })
