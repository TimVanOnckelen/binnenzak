/*
 * Waarschuwing vóór het wissen na inactiviteit (#13, ADR-0007, WCAG 2.2.1). De dialoog zelf staat
 * sinds #172 in @binnenzak/ui; hier geeft Gezinsplan zijn teksten mee.
 */
import { IdleWarning as IdleWarningView } from '@binnenzak/ui'
import { textIdleContinue, textIdleTitle, textIdleWarning } from './texts'

export function IdleWarning({ msLeft, onContinue }: { msLeft: number | null; onContinue: () => void }) {
  return (
    <IdleWarningView
      msLeft={msLeft}
      onContinue={onContinue}
      texts={{ title: textIdleTitle(), warning: textIdleWarning(), continue: textIdleContinue() }}
    />
  )
}
