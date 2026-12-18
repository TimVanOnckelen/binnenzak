/*
 * Contactpersonen van het plan (#181, spec §2.4): rol, naam, telefoonnummer, wanneer bellen en de
 * fasen waarin de persoon getoond wordt. Alles met het toetsenbord: toevoegen, bewerken, herordenen
 * met knoppen (geen slepen, WCAG 2.5.7) en verwijderen met een knop om het terug te zetten.
 *
 * Privacy: de velden hebben `autocomplete="off"`; niets komt uit een adresboek of de browser. Naam en
 * nummer staan nooit in een melding, een foutmelding of een aria-label: die gebruiken alleen het
 * volgnummer (spec §5). Een ongeldig nummer komt nooit in het plan; de fout noemt het nummer niet.
 */
import { useRef, useState } from 'react'
import { Button, Checkbox, TextField, useNotice } from '@binnenzak/ui'
import { randomId } from '@binnenzak/core'
import { SCHEMA_LIMITS, type Contact, type SignaleringsplanPayload } from '../format/types'
import { t } from '../i18n'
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
} from './planEdit'

interface Props {
  plan: SignaleringsplanPayload
  readOnly: boolean
  onChange: (plan: SignaleringsplanPayload) => void
}

export function ContactenEditor({ plan, readOnly, onChange }: Props) {
  const { notify } = useNotice()
  const [verwijderd, setVerwijderd] = useState<{ contact: Contact; index: number } | null>(null)
  const toevoegRef = useRef<HTMLButtonElement>(null)
  const terugRef = useRef<HTMLButtonElement>(null)
  const verplaatsRefs = useRef(new Map<string, HTMLButtonElement>())
  const { contacten } = plan
  const kanBij = kanContactToevoegen(plan)
  const titelId = 'contacten-titel'

  const voegToe = () => {
    if (!kanBij) return
    const id = randomId()
    onChange(addContact(plan, id))
    setVerwijderd(null)
    notify({ id: 'contact-toegevoegd', tone: 'info', text: t('contacten.toegevoegd', { n: contacten.length + 1 }) })
    // De rol van de nieuwe contactpersoon krijgt de focus (WCAG 2.4.3).
    setTimeout(() => document.getElementById(`contact-${id}-rol`)?.focus(), 0)
  }
  const verplaats = (c: Contact, i: number, richting: -1 | 1) => {
    const naar = i + richting
    // Grensknoppen zijn aria-disabled en blijven focusbaar: een klik doet dan niets.
    if (naar < 0 || naar >= contacten.length) return
    onChange(moveContact(plan, c.id, richting))
    notify({ id: 'contact-verplaatst', tone: 'info', text: t('contacten.verplaatst', { van: i + 1, naar: naar + 1, totaal: contacten.length }) })
    queueMicrotask(() => setTimeout(() => verplaatsRefs.current.get(`${c.id}:${richting}`)?.focus(), 0))
  }
  const verwijder = (c: Contact, i: number) => {
    onChange(removeContact(plan, c.id))
    setVerwijderd({ contact: c, index: i })
    notify({ tone: 'info', text: t('contacten.verwijderd', { n: i + 1 }) })
    // De contactpersoon verdwijnt: de focus naar de knop om hem terug te zetten (WCAG 2.4.3).
    setTimeout(() => terugRef.current?.focus(), 0)
  }
  const zetTerug = () => {
    if (!verwijderd) return
    onChange(restoreContact(plan, verwijderd.contact, verwijderd.index))
    setVerwijderd(null)
    notify({ tone: 'info', text: t('contacten.teruggezet') })
    setTimeout(() => toevoegRef.current?.focus(), 0)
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
      {verwijderd && (
        <Button ref={terugRef} disabled={readOnly || !kanBij} onClick={zetTerug}>{t('contacten.terugzetten')}</Button>
      )}
      <Button ref={toevoegRef} disabled={readOnly} aria-disabled={!kanBij} aria-describedby={kanBij ? undefined : 'contacten-vol'} onClick={voegToe}>
        {t('contacten.toevoegen')}
      </Button>
      {!kanBij && <p id="contacten-vol" className="editor-hint">{t('contacten.vol')}</p>}
    </section>
  )
}

interface VeldenProps {
  contact: Contact
  nummer: number
  totaal: number
  plan: SignaleringsplanPayload
  readOnly: boolean
  onChange: (p: SignaleringsplanPayload) => void
  onVerplaats: (richting: -1 | 1) => void
  onVerwijder: () => void
  verplaatsRef: (key: -1 | 1) => (el: HTMLButtonElement | null) => void
}

function ContactVelden({ contact: c, nummer, totaal, plan, readOnly, onChange, onVerplaats, onVerwijder, verplaatsRef }: VeldenProps) {
  // Het concept van het nummer: een ongeldig nummer komt nooit in het plan, maar de begeleider ziet
  // wat ze typt en waarom het niet kan (WCAG 3.3.1).
  const [concept, setConcept] = useState<string | null>(null)
  const telefoon = concept ?? c.telefoon ?? ''
  const fout = concept === null ? null : telefoonFout(concept)
  const naam = t('contacten.naam', { n: nummer })
  const id = `contact-${c.id}`
  const vol = c.faseIds.length >= SCHEMA_LIMITS.faseIdsPerContact
  return (
    <>
      <div className="editor-velden">
        <TextField
          id={`${id}-rol`}
          label={t('contacten.rol')}
          autoComplete="off"
          maxLength={SCHEMA_LIMITS.rol}
          disabled={readOnly}
          value={c.rol}
          onChange={(e) => onChange(setContactTekst(plan, c.id, 'rol', e.target.value))}
        />
        <TextField
          label={t('contacten.persoonsnaam')}
          autoComplete="off"
          maxLength={SCHEMA_LIMITS.naam}
          disabled={readOnly}
          value={c.naam ?? ''}
          onChange={(e) => onChange(setContactTekst(plan, c.id, 'naam', e.target.value))}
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
            if (telefoonFout(waarde) === null) onChange(setContactTelefoon(plan, c.id, waarde))
          }}
          onBlur={() => setConcept(null)}
        />
        <TextField
          label={t('contacten.wanneer')}
          autoComplete="off"
          maxLength={SCHEMA_LIMITS.wanneer}
          disabled={readOnly}
          value={c.wanneer ?? ''}
          onChange={(e) => onChange(setContactTekst(plan, c.id, 'wanneer', e.target.value))}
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
              onChange={(e) => onChange(setContactFase(plan, c.id, f.id, e.target.checked))}
            />
          )
        })}
        {vol && <p className="editor-hint">{t('contacten.fasenVol')}</p>}
      </fieldset>
      <div className="item-acties" role="group" aria-label={naam}>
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
    </>
  )
}
