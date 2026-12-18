/*
 * Contactpersonen van het plan (#181, spec §2.4; #222, B-70): rol, naam, telefoonnummer, wanneer bellen en de
 * fasen waarin de persoon getoond wordt. In de matrix staat "Wie bellen" als laatste kolom per fase; een
 * contactpersoon bewerk je in een kleine dialoog (deze file), die je opent met "＋ contact" of met een klik op
 * een contactpersoon. Alles met het toetsenbord; verwijderen kan in de dialoog, met een melding om het terug te
 * zetten.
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
import { useState } from 'react'
import { Button, Checkbox, TextField, useNotice } from '@binnenzak/ui'
import { SCHEMA_LIMITS, type Contact, type SignaleringsplanPayload } from '../format/types'
import { t } from '../i18n'
import type { EditInfo } from '../collab'
import { Dialoog } from './Dialoog'
import { CONTACT } from './contactStapel'
import {
  moveContact,
  setContactFase,
  setContactTekst,
  setContactTelefoon,
  telefoonFout,
  telefoonSchemaFout,
} from './planEdit'

interface DialoogProps {
  contact: Contact
  nummer: number
  totaal: number
  plan: SignaleringsplanPayload
  readOnly: boolean
  onChange: (p: SignaleringsplanPayload, change: EditInfo) => void
  onSluit: () => void
  onVerwijder: () => void
}

/** Alle velden van één contactpersoon in een dialoog. Het kopje noemt alleen het volgnummer, nooit de naam (spec §5). */
export function ContactDialoog({ contact: c, nummer, totaal, plan, readOnly, onChange, onSluit, onVerwijder }: DialoogProps) {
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
  const vol = c.faseIds.length >= SCHEMA_LIMITS.faseIdsPerContact
  return (
    <Dialoog
      titel={naam}
      onSluit={() => {
        // Een nummer dat nog fout is, komt nooit in het plan: dat zeggen we bij het sluiten niet stil weg.
        if (concept !== null && telefoonFout(concept) !== null) notify({ id: `telefoon-fout-${c.id}`, tone: 'error', text: t('contacten.telefoonFoutMelding', { n: nummer }) })
        else dismiss(`telefoon-fout-${c.id}`)
        onSluit()
      }}
      klaarLabel={t('editor.klaarKort')}
      sluitLabel={t('editor.dialoogSluiten')}
      acties={
        <>
          <Button variant="danger" disabled={readOnly} aria-label={`${t('contacten.verwijderen')}: ${naam}`} onClick={onVerwijder}>
            {t('contacten.verwijderen')}
          </Button>
          <Button disabled={readOnly} aria-disabled={nummer === 1} aria-label={`${t('editor.omhoog')}: ${naam}`} onClick={() => nummer > 1 && onChange(moveContact(plan, c.id, -1), CONTACT)}>
            {t('editor.omhoog')}
          </Button>
          <Button disabled={readOnly} aria-disabled={nummer === totaal} aria-label={`${t('editor.omlaag')}: ${naam}`} onClick={() => nummer < totaal && onChange(moveContact(plan, c.id, 1), CONTACT)}>
            {t('editor.omlaag')}
          </Button>
        </>
      }
    >
      <div className="contact-groep" role="group" aria-label={naam}>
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
        <p className="editor-hint">{t('contacten.hint')}</p>
      </div>
    </Dialoog>
  )
}
