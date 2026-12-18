/*
 * Het afdrukblad van Signaleringsplan (#182, spec signaleringsplan.md §5.3, §6.2, §6.3 en §7.1): het bord
 * (fasen naast elkaar) of, als dat niet past of niet gekozen is, de leesversie (fasen onder elkaar).
 * Elke fase toont naam, volgnummer, pictogram en een patroonklasse: ook zonder kleur herkenbaar
 * (WCAG 1.4.1). Geen knoppen, opmerkingen of geschiedenis op het blad. Alleen tekst uit het plan als
 * React-tekst; items gaan eerst door de sanitizer (spec §10).
 *
 * Het blad staat op het scherm buiten beeld en wordt alleen zichtbaar op papier (app.css). De
 * lettergrootte gaat via een constructed stylesheet, niet via een inline stijl (CSP, ADR-0001).
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { sanitizeHtml } from '@binnenzak/richtext'
import { t } from '../i18n'
import { ToonIcoon } from '../edit/toon'
import { toonNaam } from '../edit/toonTeksten'
import { LIJSTEN, type Contact, type Fase, type Item, type Lijst, type SignaleringsplanPayload } from '../format/types'
import { bepaalAfdruk, bladKlasse, bordKolommen, maakLetterBlad, type AfdrukInstelling, type AfdrukKeuze } from './papier'

const LIJST_KOP: Record<Lijst, () => string> = {
  signalen: () => t('afdruk.lijst.signalen'),
  doen: () => t('afdruk.lijst.doen'),
  nietDoen: () => t('afdruk.lijst.nietDoen'),
  triggers: () => t('afdruk.lijst.triggers'),
}

/** Een datum `JJJJ-MM-DD` als lokale datum; iets anders (of ontbrekend) geeft niets. */
function datumTekst(waarde: string | null | undefined): string {
  if (!waarde || !/^\d{4}-\d{2}-\d{2}$/.test(waarde)) return ''
  const d = new Date(`${waarde}T12:00:00`)
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('nl-BE', { dateStyle: 'long' }).format(d)
}

function ItemTekst({ item }: { item: Item }) {
  return <li className="afdruk-item" dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.html, 'beperkt') }} />
}

function ContactRegel({ contact, gegevens }: { contact: Contact; gegevens: boolean }) {
  const naam = gegevens ? contact.naam : undefined
  const telefoon = gegevens ? contact.telefoon : undefined
  return (
    <li className="afdruk-contact">
      <strong>{contact.rol}</strong>
      {naam ? <span>{`, ${naam}`}</span> : null}
      {telefoon ? <span className="afdruk-telefoon">{` ${telefoon}`}</span> : null}
      {contact.wanneer ? <span>{` (${contact.wanneer})`}</span> : null}
    </li>
  )
}

function FaseBlok({ fase, nummer, contacten, gegevens }: { fase: Fase; nummer: number; contacten: Contact[]; gegevens: boolean }) {
  const kopId = `afdruk-fase-${nummer}`
  return (
    <section className={`afdruk-fase patroon-${fase.toon}`} data-toon={fase.toon} aria-labelledby={kopId}>
      <header className="afdruk-fasekop">
        <div className="afdruk-band" aria-hidden="true" />
        <h2 id={kopId}>
          <ToonIcoon toon={fase.toon} />
          <span className="afdruk-faseregel">{`${nummer} · ${fase.naam || toonNaam(fase.toon)}`}</span>
        </h2>
        {fase.omschrijving ? <p className="afdruk-omschrijving">{fase.omschrijving}</p> : null}
      </header>
      <div className="afdruk-fasebody">
        {LIJSTEN.map((lijst) =>
          fase[lijst].length === 0 ? null : (
            <div key={lijst} className="afdruk-lijst">
              <h3>{LIJST_KOP[lijst]()}</h3>
              <ul className="afdruk-items">
                {fase[lijst].map((item) => (
                  <ItemTekst key={item.id} item={item} />
                ))}
              </ul>
            </div>
          ),
        )}
        {contacten.length > 0 && (
          <div className="afdruk-lijst">
            <h3>{t('afdruk.contacten')}</h3>
            <ul className="afdruk-items afdruk-contacten">
              {contacten.map((c) => (
                <ContactRegel key={c.id} contact={c} gegevens={gegevens} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}

export interface AfdrukProps {
  plan: SignaleringsplanPayload
  instelling: AfdrukInstelling
  /** Aangeroepen als de keuze (bord of leesversie, lettergrootte) gemaakt is en het blad klaar is om af te drukken. */
  onKlaar: (keuze: AfdrukKeuze) => void
}

/** Moet met een `key` van de instelling gemonteerd worden: de meting loopt één keer per mounten. */
export function Afdruk({ plan, instelling, onKlaar }: AfdrukProps) {
  const bladRef = useRef<HTMLDivElement>(null)
  const [keuze, setKeuze] = useState<AfdrukKeuze | null>(null)
  const direct = plan.view === 'leesversie' || plan.fasen.length > 6
  const modus = keuze?.modus ?? (direct ? 'leesversie' : 'bord')

  useLayoutEffect(() => {
    const letters = maakLetterBlad()
    const past = (pt: number): boolean => {
      const el = bladRef.current
      if (!el) return true
      letters.zet(pt)
      return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1
    }
    const gekozen = bepaalAfdruk({ papier: instelling.papier, groter: instelling.groter, view: plan.view, aantalFasen: plan.fasen.length, past })
    letters.zet(gekozen.pt)
    setKeuze(gekozen)
    onKlaar(gekozen)
    return letters.verwijder
    // Eén meting per montage: de ouder geeft een nieuwe `key` bij een andere instelling of een ander plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const { kop } = plan
  const naam = kop.voornaam || t('app.naamloos')
  const opgesteld = datumTekst(kop.opgesteldOp)
  const evaluatie = datumTekst(kop.evaluatieOp)
  const gegevens = instelling.contactgegevens
  const vandaag = new Intl.DateTimeFormat('nl-BE', { dateStyle: 'long' }).format(new Date())
  const klasse = `afdruk-blad ${bladKlasse(instelling.papier, instelling.richting)} afdruk-${instelling.papier} afdruk-${modus}${modus === 'bord' ? ` afdruk-kolommen-${bordKolommen(plan.fasen.length)}` : ''}`

  return (
    <div className={`afdruk-wortel${instelling.zwartWit ? ' afdruk-zw' : ''}`} data-modus={modus}>
      <div ref={bladRef} className={klasse}>
        <header className="afdruk-plankop">
          <div>
            <h1>
              {naam}
              {instelling.achternaam && kop.achternaam ? ` ${kop.achternaam}` : ''}
            </h1>
            <p className="afdruk-gegevens">
              {[
                opgesteld && t('afdruk.opgesteldOp', { datum: opgesteld }),
                evaluatie && t('afdruk.evaluatieOp', { datum: evaluatie }),
                kop.opgesteldDoor && t('afdruk.opgesteldDoor', { naam: kop.opgesteldDoor }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </header>
        <div className="afdruk-fasen">
          {plan.fasen.map((fase, i) => (
            <FaseBlok key={fase.id} fase={fase} nummer={i + 1} gegevens={gegevens} contacten={plan.contacten.filter((c) => c.faseIds.includes(fase.id))} />
          ))}
        </div>
      </div>
      <p className="afdruk-voet">{t('afdruk.voet', { datum: vandaag })}</p>
    </div>
  )
}
