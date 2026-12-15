import { useCallback, useEffect, useRef } from 'react'
import { t } from '../i18n'
import type { NoticeApi } from './useNotice'

/**
 * Bevestigingen ('bewaard', 'verwijderd') als Notice (#134). Elke bevestiging krijgt een eigen id
 * en vervangt de vorige: een nieuw element in de live region wordt voorgelezen, ook bij dezelfde
 * tekst als daarnet (WCAG 4.1.3). Met `undo` komt de actie 'Ongedaan maken' erbij.
 * De melding met undo sluit zodra het plan (`version`, een waarde die bij elke wijziging van
 * identiteit wisselt) verder wijzigt: 'Ongedaan maken' draait de laatste wijziging terug en mag
 * dus alleen staan zolang dat nog de verwijdering is.
 * Zet geen inhoud van het plan in `message`: de melding blijft staan tot de gebruiker ze sluit.
 */
export function useConfirm(notice: NoticeApi, undo: () => void, version?: unknown) {
  const seq = useRef(0)
  const last = useRef<string | null>(null)
  const pending = useRef(false)
  const baseline = useRef<{ v: unknown } | null>(null)
  useEffect(() => {
    if (pending.current) {
      pending.current = false
      baseline.current = { v: version }
    } else if (baseline.current && baseline.current.v !== version) {
      baseline.current = null
      if (last.current) notice.dismiss(last.current)
      last.current = null
    }
  }, [version, notice])
  return useCallback(
    (message: string, options?: { undo?: boolean }) => {
      if (last.current) notice.dismiss(last.current)
      baseline.current = null
      pending.current = !!options?.undo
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
