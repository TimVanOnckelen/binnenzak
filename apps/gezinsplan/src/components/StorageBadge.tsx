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
import { t } from '../i18n'
import { StorageBadge as UiStorageBadge } from '@binnenzak/ui'
import {
  textBadgeDevice,
  textBadgeFailed,
  textBadgeNotSaved,
  textBadgeOff,
  textBadgeSharedStatus,
  textBadgeTabOnly,
  textBadgeFile,
  textBadgeSavedAt,
} from './texts'

export interface StorageBadgeProps {
  savedAt: Date | null
  saveError: string | null
  /** Automatisch bewaren staat uit (beschermd document, conflict, geen opslag). */
  autosaveOff: boolean
  /** Bestandsnaam als "Bewaren als bestand" naar een gekoppeld bestand schrijft. */
  fileName: string | null
  onClick: () => void
  /**
   * Modus "gedeeld toestel" (#13): het plan staat alleen in het geheugen van dit tabblad.
   * Waarom dan geen "bewaard om": dat suggereert dat het plan er later nog is, wat niet zo is.
   */
  shared?: boolean
}

type BadgeState = 'ok' | 'pending' | 'error' | 'off'

export function StorageBadge({ savedAt, saveError, autosaveOff, fileName, onClick, shared = false }: StorageBadgeProps) {
  const state: BadgeState = autosaveOff ? 'off' : saveError ? 'error' : savedAt ? 'ok' : 'pending'
  const status = shared
    ? textBadgeSharedStatus()
    : state === 'off' ? textBadgeOff() : state === 'error' ? textBadgeFailed() : state === 'ok' ? textBadgeSavedAt(savedAt!) : textBadgeNotSaved()
  return (
    <UiStorageBadge
      place={shared ? textBadgeTabOnly() : textBadgeDevice()}
      status={status}
      state={shared ? 'shared' : state}
      file={fileName ? textBadgeFile(fileName) : null}
      title={t('storageBadge.erWordtNietsOnlineBewaard')}
      onClick={onClick}
    />
  )
}
