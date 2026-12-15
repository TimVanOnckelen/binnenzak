import { useCallback, useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import type { NoticeApi } from './useNotice'

/**
 * Bevestigingen ('bewaard', 'verwijderd') als Notice (#134). Elke bevestiging krijgt een eigen id
 * en vervangt de vorige: een nieuw element in de live region wordt voorgelezen, ook bij dezelfde
 * tekst als daarnet (WCAG 4.1.3). Met `undo` komt de actie 'Ongedaan maken' erbij.
 * Elke bevestiging sluit zodra het plan (`version`, een waarde die bij elke wijziging van
 * identiteit wisselt) verder wijzigt, zoals de gebruiker doorgaat met werken. Bij undo is dat
 * nodig omdat 'Ongedaan maken' de laatste wijziging terugdraait en dus alleen mag staan zolang
 * dat nog de verwijdering is; een bevestiging die alleen informeert verdwijnt zo vanzelf bij de
 * volgende handeling, zonder timer (WCAG 2.2.1).
 * Sluiten gaat via `notice.close`, zodat een focus in de vorige bevestiging naar een zinvolle plek
 * gaat in plaats van op <body> te vallen (WCAG 2.4.3).
 * Zet geen inhoud van het plan in `message`: de melding blijft staan tot de gebruiker ze sluit.
 */
export function useConfirm(notice: NoticeApi, undo: () => void, version?: unknown) {
  const seq = useRef(0)
  const last = useRef<string | null>(null)
  // `pending`: er is net bevestigd; de eerstvolgende render legt de planversie vast waarna de
  // melding hoort te staan. Een wijziging in dezelfde batch (verwijderen en bevestigen) telt zo niet mee.
  // De hook zorgt zelf voor die render (`setTick`), ook als de oproeper niet opnieuw rendert.
  const pending = useRef(false)
  const [, setTick] = useState(0)
  const baseline = useRef<{ v: unknown } | null>(null)
  useEffect(() => {
    if (pending.current) {
      pending.current = false
      baseline.current = { v: version }
    } else if (baseline.current && baseline.current.v !== version) {
      baseline.current = null
      if (last.current) notice.close(last.current)
      last.current = null
    }
  })
  return useCallback(
    (message: string, options?: { undo?: boolean }) => {
      if (last.current) notice.close(last.current)
      baseline.current = null
      pending.current = true
      setTick((n) => n + 1)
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
