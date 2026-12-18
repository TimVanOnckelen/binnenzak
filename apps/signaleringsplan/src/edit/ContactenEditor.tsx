/*
 * Contactpersonen van het plan (#181, spec §2.4): rol, naam, telefoonnummer, wanneer bellen en de
 * fasen waarin de persoon getoond wordt. Alles met het toetsenbord: toevoegen, bewerken, herordenen
 * met knoppen (geen slepen, WCAG 2.5.7) en verwijderen met een knop om het terug te zetten.
 *
 * Privacy: de velden hebben `autocomplete="off"`; niets komt uit een adresboek of de browser. Naam en
 * nummer staan nooit in een melding, een foutmelding of een aria-label: die gebruiken alleen het
 * volgnummer (spec §5). Een ongeldig nummer komt nooit in het plan; de fout noemt het nummer niet.
 *
 * Ongedaan maken: elke verwijderde contactpersoon gaat op een stapel, niet alleen de laatste. Waarom:
 * een tweede verwijdering mag de eerste niet onherroepelijk maken; een nummer dat een beller later
 * nodig heeft, is vaak moeilijk terug te vinden. De stapel leeft alleen in het geheugen van dit
 * tabblad (zoals het plan zelf) en hoort bij één plan: bij een ander plan (andere `kop.id`) is ze
 * leeg, zodat een contactpersoon van plan A nooit in plan B terechtkomt.
 */
import { useRef, useState } from 'react'
import { Button, Checkbox, TextField, useNotice } from '@binnenzak/ui'
import { randomId } from '@binnenzak/core'
import { SCHEMA_LIMITS, type Contact, type SignaleringsplanPayload } from '../format/types'
import { t } from '../i18n'
import type { EditInfo } from '../collab'
import {
  addContact,
  kanContactToevoegen,
  moveContact,
  removeContact,
  restoreContact,
  setContactFase,
  setContactTekst,
  setContactTelefoon,
  telefoonFout,
  telefoonSchemaFout,
} from './planEdit'

interface Props {
  plan: SignaleringsplanPayload
  readOnly: boolean
  /** Elke wijziging van een contactpersoon is in de geschiedenis "Contactpersoon gewijzigd" (spec §5.1), nooit een naam of nummer. */
  onChange: (plan: SignaleringsplanPayload, change: EditInfo) => void
  /** Gedeeld toestel (ADR-0007): na een geslaagd bewaren is er niets meer terug te zetten. */
  shared?: boolean
  /** Telt op bij elk geslaagd bewaren van het plan. */
  bewaardTeller?: number
}

const CONTACT: EditInfo = { soort: 'contact' }

/** Hoogstens zoveel verwijderde contactpersonen blijven terug te zetten (dataminimalisatie, ADR-0001). */
export const MAX_TERUGZETTEN = 5

export function ContactenEditor({ plan, readOnly, onChange, shared = false, bewaardTeller = 0 }: Props) {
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
  const toevoegRef = useRef<HTMLButtonElement>(null)
  const terugRef = useRef<HTMLButtonElement>(null)
  const verplaatsRefs = useRef(new Map<string, HTMLButtonElement>())
  const { contacten } = plan
  const kanBij = kanContactToevoegen(plan)
  const titelId = 'contacten-titel'

  const voegToe = () => {
    if (!kanBij) return
    const id = randomId()
    onChange(addContact(plan, id), CONTACT)
    notify({ id: 'contact-toegevoegd', tone: 'info', text: t('contacten.toegevoegd', { n: contacten.length + 1 }) })
    // De rol van de nieuwe contactpersoon krijgt de focus (WCAG 2.4.3).
    setTimeout(() => document.getElementById(`contact-${id}-rol`)?.focus(), 0)
  }
  const verplaats = (c: Contact, i: number, richting: -1 | 1) => {
    const naar = i + richting
    // Grensknoppen zijn aria-disabled en blijven focusbaar: een klik doet dan niets.
    if (naar < 0 || naar >= contacten.length) return
    onChange(moveContact(plan, c.id, richting), CONTACT)
    notify({ id: 'contact-verplaatst', tone: 'info', text: t('contacten.verplaatst', { van: i + 1, naar: naar + 1, totaal: contacten.length }) })
    queueMicrotask(() => setTimeout(() => verplaatsRefs.current.get(`${c.id}:${richting}`)?.focus(), 0))
  }
  const verwijder = (c: Contact, i: number) => {
    onChange(removeContact(plan, c.id), CONTACT)
    setStapel({ planId: plan.kop.id, items: [...verwijderd, { contact: c, index: i }].slice(-MAX_TERUGZETTEN) })
    dismiss(`telefoon-fout-${c.id}`)
    notify({ tone: 'info', text: t('contacten.verwijderd', { n: i + 1 }) })
    // De contactpersoon verdwijnt: de focus naar de knop om hem terug te zetten (WCAG 2.4.3).
    setTimeout(() => terugRef.current?.focus(), 0)
  }
  const zetTerug = () => {
    const laatste = verwijderd.at(-1)
    if (!laatste || !kanBij || readOnly) return
    onChange(restoreContact(plan, laatste.contact, laatste.index), CONTACT)
    const rest = verwijderd.slice(0, -1)
    setStapel({ planId: plan.kop.id, items: rest })
    notify({ tone: 'info', text: t('contacten.teruggezet') })
    // Is er nog iets terug te zetten, dan blijft de knop en de focus erop; anders naar Toevoegen.
    setTimeout(() => (rest.length > 0 ? terugRef.current : toevoegRef.current)?.focus(), 0)
  }

  return (
    <section aria-labelledby={titelId} className="editor-kaart contacten-kaart">
      <h2 id={titelId}>{t('contacten.titel')}</h2>
      <p className="editor-hint">{t('contacten.hint')}</p>
      {contacten.length === 0 ? (
        <p className="editor-leeg">{t('contacten.leeg')}</p>
      ) : (
        <ol className="editor-items" aria-labelledby={titelId}>
          {contacten.map((c, i) => (
            <li key={c.id} className="editor-item contact-item">
              <ContactVelden
                contact={c}
                nummer={i + 1}
                totaal={contacten.length}
                plan={plan}
                readOnly={readOnly}
                onChange={onChange}
                onVerplaats={(r) => verplaats(c, i, r)}
                onVerwijder={() => verwijder(c, i)}
                verplaatsRef={(key) => (el) => {
                  if (el) verplaatsRefs.current.set(`${c.id}:${key}`, el)
                  else verplaatsRefs.current.delete(`${c.id}:${key}`)
                }}
              />
            </li>
          ))}
        </ol>
      )}
      {verwijderd.length > 0 && (
        <Button ref={terugRef} aria-disabled={readOnly || !kanBij} onClick={zetTerug}>
          {verwijderd.length === 1 ? t('contacten.terugzetten') : t('contacten.terugzettenAantal', { n: verwijderd.length })}
        </Button>
      )}
      <Button ref={toevoegRef} disabled={readOnly} aria-disabled={!kanBij} aria-describedby={kanBij ? undefined : 'contacten-vol'} onClick={voegToe}>
        {t('contacten.toevoegen')}
      </Button>
      {!kanBij && <p id="contacten-vol" className="editor-hint">{t('contacten.vol')}</p>}
    </section>
  )
}

interface Verwijderd {
  contact: Contact
  index: number
}

interface VeldenProps {
  contact: Contact
  nummer: number
  totaal: number
  plan: SignaleringsplanPayload
  readOnly: boolean
  onChange: (p: SignaleringsplanPayload, change: EditInfo) => void
  onVerplaats: (richting: -1 | 1) => void
  onVerwijder: () => void
  verplaatsRef: (key: -1 | 1) => (el: HTMLButtonElement | null) => void
}

function ContactVelden({ contact: c, nummer, totaal, plan, readOnly, onChange, onVerplaats, onVerwijder, verplaatsRef }: VeldenProps) {
  const { notify, dismiss } = useNotice()
  const [verlaten, setVerlaten] = useState(false)
  // Het concept van het nummer: een ongeldig nummer komt nooit in het plan, maar de begeleider ziet
  // wat ze typt en waarom het niet kan (WCAG 3.3.1). Het concept blijft staan tot het nummer klopt,
  // ook na het verlaten van het veld: stil terugspringen naar het oude nummer zou de begeleider
  // laten denken dat het nieuwe nummer bewaard is (WCAG 3.3.1, 3.3.3).
  const [concept, setConcept] = useState<string | null>(null)
  const telefoon = concept ?? c.telefoon ?? ''
  const fout = concept === null ? null : verlaten ? telefoonFout(concept) : telefoonSchemaFout(concept)
  const naam = t('contacten.naam', { n: nummer })
  const id = `contact-${c.id}`
  const kopId = `${id}-kop`
  const vol = c.faseIds.length >= SCHEMA_LIMITS.faseIdsPerContact
  return (
    // Eén benoemde groep per contactpersoon met al zijn velden, fasen en acties: zo hoort een
    // schermlezer bij elk veld bij welke contactpersoon het hoort (WCAG 1.3.1, 2.4.6). Het kopje
    // noemt alleen het volgnummer, nooit de naam (spec §5).
    <div className="contact-groep" role="group" aria-labelledby={kopId}>
      <h3 id={kopId} className="contact-kop">{naam}</h3>
      <div className="editor-velden">
        <TextField
          id={`${id}-rol`}
          label={t('contacten.rol')}
          autoComplete="off"
          maxLength={SCHEMA_LIMITS.rol}
          disabled={readOnly}
          value={c.rol}
          onChange={(e) => onChange(setContactTekst(plan, c.id, 'rol', e.target.value), { soort: 'contact', key: `contact.${c.id}.rol` })}
        />
        <TextField
          label={t('contacten.persoonsnaam')}
          autoComplete="off"
          maxLength={SCHEMA_LIMITS.naam}
          disabled={readOnly}
          value={c.naam ?? ''}
          onChange={(e) => onChange(setContactTekst(plan, c.id, 'naam', e.target.value), { soort: 'contact', key: `contact.${c.id}.naam` })}
        />
        <TextField
          label={t('contacten.telefoon')}
          type="text"
          inputMode="tel"
          autoComplete="off"
          maxLength={SCHEMA_LIMITS.telefoon}
          disabled={readOnly}
          value={telefoon}
          hint={t('contacten.telefoonHint')}
          error={fout ? t('contacten.telefoonFout') : undefined}
          onChange={(e) => {
            const waarde = e.target.value
            setConcept(waarde)
            setVerlaten(false)
            if (telefoonSchemaFout(waarde) === null) onChange(setContactTelefoon(plan, c.id, waarde), { soort: 'contact', key: `contact.${c.id}.telefoon` })
          }}
          onBlur={() => {
            if (concept === null) return
            setVerlaten(true)
            if (telefoonFout(concept) === null) {
              setConcept(null)
              setVerlaten(false)
              dismiss(`telefoon-fout-${c.id}`)
              return
            }
            // De fout ook aankondigen in de live region: het foutveld zelf wordt pas voorgelezen
            // als het opnieuw de focus krijgt. Vaste tekst met het volgnummer, nooit het nummer.
            notify({ id: `telefoon-fout-${c.id}`, tone: 'error', text: t('contacten.telefoonFoutMelding', { n: nummer }) })
          }}
        />
        <TextField
          label={t('contacten.wanneer')}
          autoComplete="off"
          maxLength={SCHEMA_LIMITS.wanneer}
          disabled={readOnly}
          value={c.wanneer ?? ''}
          onChange={(e) => onChange(setContactTekst(plan, c.id, 'wanneer', e.target.value), { soort: 'contact', key: `contact.${c.id}.wanneer` })}
        />
      </div>
      <fieldset className="contact-fasen" disabled={readOnly}>
        <legend>{t('contacten.fasen')}</legend>
        {plan.fasen.map((f) => {
          const aan = c.faseIds.includes(f.id)
          return (
            <Checkbox
              key={f.id}
              label={f.naam === '' ? t('contacten.faseLeeg') : f.naam}
              checked={aan}
              disabled={!aan && vol}
              onChange={(e) => onChange(setContactFase(plan, c.id, f.id, e.target.checked), CONTACT)}
            />
          )
        })}
        {vol && <p className="editor-hint">{t('contacten.fasenVol')}</p>}
      </fieldset>
      <div className="item-acties" role="group" aria-label={t('contacten.acties', { n: nummer })}>
        <Button ref={verplaatsRef(-1)} className="btn-klein" disabled={readOnly} aria-disabled={nummer === 1} aria-label={`${t('editor.omhoog')}: ${naam}`} onClick={() => onVerplaats(-1)}>
          {t('editor.omhoog')}
        </Button>
        <Button ref={verplaatsRef(1)} className="btn-klein" disabled={readOnly} aria-disabled={nummer === totaal} aria-label={`${t('editor.omlaag')}: ${naam}`} onClick={() => onVerplaats(1)}>
          {t('editor.omlaag')}
        </Button>
        <Button variant="danger" className="btn-klein" disabled={readOnly} aria-label={`${t('contacten.verwijderen')}: ${naam}`} onClick={onVerwijder}>
          {t('contacten.verwijderen')}
        </Button>
      </div>
    </div>
  )
}
