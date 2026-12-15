import { Button } from '@binnenzak/ui'
/*
 * Scherm na afmelden of inactiviteit in de modus `shared` (#13), of nadat de licentie die modus
 * oplegde (#19). Het plan is gewist en de
 * pagina herladen, dus dit scherm heeft geen toegang tot iets van de vorige sessie.
 */
import { useEffect, useRef } from 'react'
import type { SessionEndReason } from '../deviceMode'
import { textSessionEnded, textSessionEndedShared, textSessionEndedTab, textSessionEndedTitle, textSessionRestart, textSharedWipeIncomplete } from './texts'

export function SessionEnded({ reason, wipeIncomplete }: { reason: SessionEndReason; wipeIncomplete: boolean }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  return (
    <main className="session-ended">
      <h1 ref={title} tabIndex={-1}>{textSessionEndedTitle()}</h1>
      <p>{reason === 'afgemeld' ? textSessionEnded() : reason === 'gedeeld' ? textSessionEndedShared() : textSessionEndedTab()}</p>
      {wipeIncomplete && <p role="alert" className="session-ended-error">{textSharedWipeIncomplete()}</p>}
      <Button variant="primary" onClick={() => window.location.replace('./')}>
        {textSessionRestart()}
      </Button>
    </main>
  )
}
