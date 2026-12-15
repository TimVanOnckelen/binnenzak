import { useCallback, useRef } from 'react'
import { t } from '../i18n'
import type { NoticeApi } from './useNotice'

/**
 * Bevestigingen ('bewaard', 'verwijderd') als Notice (#134). Elke bevestiging krijgt een eigen id
 * en vervangt de vorige: een nieuw element in de live region wordt voorgelezen, ook bij dezelfde
 * tekst als daarnet (WCAG 4.1.3). Met `undo` komt de actie 'Ongedaan maken' erbij.
 * Zet geen inhoud van het plan in `message`: de melding blijft staan tot de gebruiker ze sluit.
 */
export function useConfirm(notice: NoticeApi, undo: () => void) {
  const seq = useRef(0)
  const last = useRef<string | null>(null)
  return useCallback(
    (message: string, options?: { undo?: boolean }) => {
      if (last.current) notice.dismiss(last.current)
      const id = `bevestiging-${++seq.current}`
      last.current = id
      notice.notify({
        id,
        tone: 'info',
        text: message,
        action: options?.undo ? { label: t('app.ongedaanMaken'), onSelect: () => { undo(); notice.close(id) } } : undefined,
      })
    },
    [notice, undo],
  )
}
