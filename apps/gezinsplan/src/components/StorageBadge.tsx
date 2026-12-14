/*
 * Waar het lopende plan bewaard wordt, en hoe het ervoor staat (#11). Vervangt de tekst
 * "Bewaard op dit toestel" in de werkbalk.
 *
 * Waarom tekst en niet alleen een kleur: een status die alleen uit kleur bestaat, mist wie
 * kleuren niet onderscheidt (WCAG 1.4.1). Waarom geen live region: fouten en een uitgeschakelde
 * autosave komen al als Notice in een live region; de badge daarbovenop zou bij elke autosave
 * opnieuw voorgelezen worden.
 *
 * Privacy (ADR-0001): de bestandsnaam kan de naam van een kind bevatten. Ze staat alleen op het
 * scherm, zoals de rest van het plan, en komt nooit in een log.
 */
import { TEXT_BADGE_DEVICE, TEXT_BADGE_FAILED, TEXT_BADGE_NOT_SAVED, TEXT_BADGE_OFF, textBadgeFile, textBadgeSavedAt } from './texts'

export interface StorageBadgeProps {
  savedAt: Date | null
  saveError: string | null
  /** Automatisch bewaren staat uit (beschermd document, conflict, geen opslag). */
  autosaveOff: boolean
  /** Bestandsnaam als "Bewaren als bestand" naar een gekoppeld bestand schrijft. */
  fileName: string | null
  onClick: () => void
}

type BadgeState = 'ok' | 'pending' | 'error' | 'off'

export function StorageBadge({ savedAt, saveError, autosaveOff, fileName, onClick }: StorageBadgeProps) {
  const state: BadgeState = autosaveOff ? 'off' : saveError ? 'error' : savedAt ? 'ok' : 'pending'
  const status =
    state === 'off' ? TEXT_BADGE_OFF : state === 'error' ? TEXT_BADGE_FAILED : state === 'ok' ? textBadgeSavedAt(savedAt!) : TEXT_BADGE_NOT_SAVED
  return (
    <button
      type="button"
      className="saved storage-badge"
      data-state={state}
      onClick={onClick}
      title="Er wordt niets online bewaard. Meer in de privacyverklaring."
    >
      <span className="storage-badge-place">{TEXT_BADGE_DEVICE}</span>
      <span aria-hidden="true"> · </span>
      <span className="storage-badge-status">{status}</span>
      {fileName && (
        <>
          <span aria-hidden="true"> · </span>
          <span className="storage-badge-file">{textBadgeFile(fileName)}</span>
        </>
      )}
    </button>
  )
}
