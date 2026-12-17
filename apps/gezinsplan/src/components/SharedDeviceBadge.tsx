/*
 * Badge "Gedeeld toestel" in de topbar (#13, ADR-0007). De badge zelf staat sinds #172 in
 * @binnenzak/ui; hier geeft Gezinsplan zijn teksten mee, met de inactiviteitstijd ingevuld.
 */
import { SharedDeviceBadgeView } from '@binnenzak/ui'
import { textSharedBadge, textSharedExplain } from './texts'

export function SharedDeviceBadge({ idleMinutes }: { idleMinutes: number }) {
  return <SharedDeviceBadgeView texts={{ badge: textSharedBadge(), explain: textSharedExplain(idleMinutes) }} />
}
