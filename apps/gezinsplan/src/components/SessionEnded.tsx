/*
 * Scherm na afmelden of inactiviteit in de modus `shared` (#13), of nadat de licentie die modus
 * oplegde (#19). Het scherm zelf staat sinds #172 in @binnenzak/ui; hier geeft Gezinsplan zijn
 * teksten mee.
 */
import { SessionEndedView } from '@binnenzak/ui'
import type { SessionEndReason } from '../deviceMode'
import { textSessionEnded, textSessionEndedShared, textSessionEndedTab, textSessionEndedTitle, textSessionRestart, textSharedWipeIncomplete } from './texts'

export function SessionEnded({ reason, wipeIncomplete }: { reason: SessionEndReason; wipeIncomplete: boolean }) {
  return (
    <SessionEndedView
      reason={reason}
      wipeIncomplete={wipeIncomplete}
      texts={{
        title: textSessionEndedTitle(),
        reason: { afgemeld: textSessionEnded(), gedeeld: textSessionEndedShared(), tabblad: textSessionEndedTab() },
        wipeIncomplete: textSharedWipeIncomplete(),
        restart: textSessionRestart(),
      }}
    />
  )
}
