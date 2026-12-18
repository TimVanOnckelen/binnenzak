/*
 * De stapel verwijderde contactpersonen (#181, #222): zie de kop van ContactenEditor.tsx.
 */
import { useEffect, useRef, useState } from 'react'
import { useNotice } from '@binnenzak/ui'
import type { Contact, SignaleringsplanPayload } from '../format/types'
import { t } from '../i18n'
import type { EditInfo } from '../collab'
import { kanContactToevoegen, removeContact, restoreContact } from './planEdit'

export const CONTACT: EditInfo = { soort: 'contact' }

/** Hoogstens zoveel verwijderde contactpersonen blijven terug te zetten (dataminimalisatie, ADR-0001). */
export const MAX_TERUGZETTEN = 5

interface Verwijderd {
  contact: Contact
  index: number
}

interface StapelProps {
  plan: SignaleringsplanPayload
  readOnly: boolean
  onChange: (plan: SignaleringsplanPayload, change: EditInfo) => void
  /** Gedeeld toestel (ADR-0007): na een geslaagd bewaren is er niets meer terug te zetten. */
  shared?: boolean
  /** Telt op bij elk geslaagd bewaren van het plan. */
  bewaardTeller?: number
}

/** De stapel verwijderde contactpersonen, met het verwijderen en terugzetten (zie de kop van dit bestand). */
export function useContactStapel({ plan, readOnly, onChange, shared = false, bewaardTeller = 0 }: StapelProps) {
  const { notify, dismiss } = useNotice()
  const [stapel, setStapel] = useState<{ planId: string; items: Verwijderd[] }>({ planId: plan.kop.id, items: [] })
  // Een stapel van een ander plan telt niet (zie de kop van dit bestand).
  const verwijderd = stapel.planId === plan.kop.id ? stapel.items : []
  // Een stapel van een ander plan, of na een geslaagd bewaren in `shared` (ADR-0001, ADR-0007), wordt
  // ook echt gewist, niet alleen verborgen. Tijdens het renderen bijgesteld (geen effect nodig).
  const [vorigeTeller, setVorigeTeller] = useState(bewaardTeller)
  if (stapel.planId !== plan.kop.id) setStapel({ planId: plan.kop.id, items: [] })
  if (vorigeTeller !== bewaardTeller) {
    setVorigeTeller(bewaardTeller)
    if (shared && stapel.items.length > 0) setStapel({ planId: stapel.planId, items: [] })
  }
  const kanBij = kanContactToevoegen(plan)
  // De melding "Terugzetten" leeft langer dan deze render: ze moet het plan van dat moment gebruiken, niet het
  // plan van toen ze verscheen (anders draait ze latere wijzigingen terug).
  const nu = useRef({ plan, onChange, readOnly, verwijderd })
  useEffect(() => {
    nu.current = { plan, onChange, readOnly, verwijderd }
  })

  // Leest altijd de stapel van nu: een melding van een ander plan, of van vóór het wissen in `shared`, vindt niets.
  const zetTerug = () => {
    const { plan: huidig, onChange: wijzig, readOnly: alleenLezen, verwijderd: stapelNu } = nu.current
    const laatste = stapelNu.at(-1)
    if (!laatste || alleenLezen) return
    if (!kanContactToevoegen(huidig)) {
      notify({ id: 'contact-stapel', tone: 'warning', text: t('contacten.vol') })
      return
    }
    wijzig(restoreContact(huidig, laatste.contact, laatste.index), CONTACT)
    const rest = stapelNu.slice(0, -1)
    setStapel({ planId: huidig.kop.id, items: rest })
    notify({
      id: 'contact-stapel',
      tone: 'info',
      text: t('contacten.teruggezet'),
      action: rest.length > 0 ? { label: t('contacten.terugzettenAantal', { n: rest.length }), onSelect: zetTerug } : undefined,
    })
  }
  const verwijder = (c: Contact, i: number) => {
    onChange(removeContact(plan, c.id), CONTACT)
    const items = [...verwijderd, { contact: c, index: i }].slice(-MAX_TERUGZETTEN)
    setStapel({ planId: plan.kop.id, items })
    dismiss(`telefoon-fout-${c.id}`)
    notify({
      id: 'contact-stapel',
      tone: 'info',
      text: t('contacten.verwijderd', { n: i + 1 }),
      action: { label: t('contacten.terugzetten'), onSelect: zetTerug },
    })
  }
  return { verwijderd, kanBij, verwijder, zetTerug }
}

