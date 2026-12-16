/*
 * Scherm na afmelden of inactiviteit in de modus `shared` (#13), of nadat de licentie die modus
 * oplegde (#19); #172 verhuisd uit Gezinsplan, components/SessionEnded.tsx. Het document is gewist
 * en de pagina herladen, dus dit scherm heeft geen toegang tot iets van de vorige sessie.
 */
import { useEffect, useRef } from 'react'
import type { SessionEndReason } from '@binnenzak/core'
import { Button } from './Button'

export interface SessionEndedTexts {
  title: string
  /** Per reden: het scherm belooft niet meer dan er gebeurd is. */
  reason: Record<SessionEndReason, string>
  /** Het wissen bij de start lukte niet helemaal. */
  wipeIncomplete: string
  restart: string
}

export function SessionEndedView({
  reason,
  wipeIncomplete,
  texts,
  onRestart = () => window.location.replace('./'),
}: {
  reason: SessionEndReason
  wipeIncomplete: boolean
  texts: SessionEndedTexts
  onRestart?: () => void
}) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  return (
    <main className="session-ended">
      <h1 ref={title} tabIndex={-1}>{texts.title}</h1>
      <p>{texts.reason[reason]}</p>
      {wipeIncomplete && <p role="alert" className="session-ended-error">{texts.wipeIncomplete}</p>}
      <Button variant="primary" onClick={onRestart}>
        {texts.restart}
      </Button>
    </main>
  )
}
