/*
 * Scherm na afmelden of inactiviteit in de modus `shared` (#13). Het plan is gewist en de
 * pagina herladen, dus dit scherm heeft geen toegang tot iets van de vorige sessie.
 */
import { useEffect, useRef } from 'react'
import { TEXT_SESSION_ENDED, TEXT_SESSION_ENDED_TITLE, TEXT_SESSION_RESTART, TEXT_SHARED_WIPE_INCOMPLETE } from './texts'

export function SessionEnded({ wipeIncomplete }: { wipeIncomplete: boolean }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  return (
    <main className="session-ended">
      <h1 ref={title} tabIndex={-1}>{TEXT_SESSION_ENDED_TITLE}</h1>
      <p>{TEXT_SESSION_ENDED}</p>
      {wipeIncomplete && <p role="alert" className="session-ended-error">{TEXT_SHARED_WIPE_INCOMPLETE}</p>}
      <button type="button" className="btn btn-ink" onClick={() => window.location.replace('./')}>
        {TEXT_SESSION_RESTART}
      </button>
    </main>
  )
}
