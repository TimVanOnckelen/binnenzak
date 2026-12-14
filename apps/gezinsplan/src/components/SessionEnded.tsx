import { Button } from '@binnenzak/ui'
/*
 * Scherm na afmelden of inactiviteit in de modus `shared` (#13). Het plan is gewist en de
 * pagina herladen, dus dit scherm heeft geen toegang tot iets van de vorige sessie.
 */
import { useEffect, useRef } from 'react'
import type { SessionEndReason } from '../deviceMode'
import { TEXT_SESSION_ENDED, TEXT_SESSION_ENDED_TAB, TEXT_SESSION_ENDED_TITLE, TEXT_SESSION_RESTART, TEXT_SHARED_WIPE_INCOMPLETE } from './texts'

export function SessionEnded({ reason, wipeIncomplete }: { reason: SessionEndReason; wipeIncomplete: boolean }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  return (
    <main className="session-ended">
      <h1 ref={title} tabIndex={-1}>{TEXT_SESSION_ENDED_TITLE}</h1>
      <p>{reason === 'afgemeld' ? TEXT_SESSION_ENDED : TEXT_SESSION_ENDED_TAB}</p>
      {wipeIncomplete && <p role="alert" className="session-ended-error">{TEXT_SHARED_WIPE_INCOMPLETE}</p>}
      <Button variant="primary" onClick={() => window.location.replace('./')}>
        {TEXT_SESSION_RESTART}
      </Button>
    </main>
  )
}
