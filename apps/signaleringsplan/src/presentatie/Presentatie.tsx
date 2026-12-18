/*
 * Presentatiemodus van Signaleringsplan (#183, spec signaleringsplan.md §6.5): een overzichtsslide en
 * daarna één slide per fase, in het presentatiekader uit @binnenzak/ui (#174). Het kader zorgt voor
 * toetsenbord, touch, focusval, Esc en lettergrootte; hier staat wat bij dit plan hoort.
 *
 * - Elke slide toont de fase met naam, volgnummer en pictogram (kleur is nooit de enige drager), al haar
 *   lijsten met opmaak (via de sanitizer) en de contactpersonen van de fase.
 * - Contactpersonen: standaard alleen rol en "wanneer bellen". Naam en nummer en de voornaam staan pas
 *   in de DOM als de gebruiker "Toon ..." aanzet (keuze in het geheugen van het kader, niet bewaard).
 *   Geen `tel:`-link in de presentatie (spec §5.2).
 * - De stapregel van het kader is een live-regio (role="status"): bij elke wissel leest een schermlezer
 *   "Fase 2 van 3: Oranje" voor. Elke slide heeft ook een eigen kop.
 * - Past een fase niet op het scherm, dan scrolt de slide; de tekst wordt nooit kleiner dan het minimum
 *   (22 CSS-px, spec §6.3): dat zit in de klassen van het kader.
 *
 * Privacy (ADR-0001, ADR-0007): alleen weergave. Niets naar opslag, niets naar het netwerk.
 */
import { PresentationFrame } from '@binnenzak/ui'
import { sanitizeHtml } from '@binnenzak/richtext'
import { t } from '../i18n'
import { ToonIcoon } from '../edit/toon'
import { toonNaam } from '../edit/toonTeksten'
import { LIJSTEN, type Contact, type Fase, type Lijst, type SignaleringsplanPayload } from '../format/types'

const LIJST_KOP: Record<Lijst, () => string> = {
  signalen: () => t('afdruk.lijst.signalen'),
  doen: () => t('afdruk.lijst.doen'),
  nietDoen: () => t('afdruk.lijst.nietDoen'),
  triggers: () => t('afdruk.lijst.triggers'),
}

const faseNaam = (fase: Fase): string => fase.naam || toonNaam(fase.toon)

function ContactRegel({ contact, gegevens }: { contact: Contact; gegevens: boolean }) {
  return (
    <li className="pres-contact">
      <strong>{contact.rol}</strong>
      {gegevens && contact.naam ? <span>{`, ${contact.naam}`}</span> : null}
      {gegevens && contact.telefoon ? <span className="pres-telefoon">{` ${contact.telefoon}`}</span> : null}
      {contact.wanneer ? <span>{` (${contact.wanneer})`}</span> : null}
    </li>
  )
}

function Overzicht({ plan }: { plan: SignaleringsplanPayload }) {
  return (
    <section className="pres-slide" aria-labelledby="pres-slide-kop">
      <h2 id="pres-slide-kop" className="pres-title">{t('presentatie.overzicht')}</h2>
      <ol className="pres-overzicht" aria-label={t('presentatie.fasen')}>
        {plan.fasen.map((fase, i) => (
          <li key={fase.id} className={`pres-tegel fase-${fase.toon}`} data-toon={fase.toon}>
            <ToonIcoon toon={fase.toon} />
            <span>{`${i + 1} · ${faseNaam(fase)}`}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function FaseSlide({ fase, nummer, contacten, gegevens }: { fase: Fase; nummer: number; contacten: Contact[]; gegevens: boolean }) {
  const leeg = LIJSTEN.every((l) => fase[l].length === 0) && contacten.length === 0
  return (
    <section className={`pres-slide pres-fase fase-${fase.toon}`} data-toon={fase.toon} aria-labelledby="pres-slide-kop">
      <h2 id="pres-slide-kop" className="pres-title pres-fasekop">
        <ToonIcoon toon={fase.toon} />
        <span>{`${nummer} · ${faseNaam(fase)}`}</span>
      </h2>
      {fase.omschrijving ? <p className="pres-omschrijving">{fase.omschrijving}</p> : null}
      {leeg ? <p className="pres-leeg">{t('presentatie.faseLeeg')}</p> : null}
      {LIJSTEN.map((lijst) =>
        fase[lijst].length === 0 ? null : (
          <div key={lijst} className="pres-lijst">
            <h3 className="pres-lijstkop">{LIJST_KOP[lijst]()}</h3>
            <ul className="pres-items">
              {fase[lijst].map((item) => (
                <li key={item.id} className="pres-item" dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.html, 'beperkt') }} />
              ))}
            </ul>
          </div>
        ),
      )}
      {contacten.length > 0 && (
        <div className="pres-lijst">
          <h3 className="pres-lijstkop">{t('afdruk.contacten')}</h3>
          <ul className="pres-items pres-contacten">
            {contacten.map((c) => (
              <ContactRegel key={c.id} contact={c} gegevens={gegevens} />
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

export function Presentatie({ plan, onClose }: { plan: SignaleringsplanPayload; onClose: () => void }) {
  const aantal = plan.fasen.length
  return (
    <PresentationFrame
      count={aantal > 0 ? aantal + 1 : 0}
      onClose={onClose}
      sensitiveTitle={plan.kop.voornaam}
      texts={{
        title: t('presentatie.titel'),
        showSensitive: t('presentatie.toonGevoelig'),
        smallerLabel: t('presentatie.kleinerLabel'),
        largerLabel: t('presentatie.groterLabel'),
        stop: t('presentatie.stoppen'),
        content: t('presentatie.inhoud'),
        empty: t('presentatie.geenFasen'),
        navigation: t('presentatie.navigatie'),
        previous: t('presentatie.vorige'),
        next: t('presentatie.volgende'),
        // De stapregel is de live-regio van het kader: hier staat de aankondiging van de fase.
        step: (nu, totaal) => {
          const fase = plan.fasen[nu - 2]
          if (!fase) return t('presentatie.stapOverzicht', { totaal: String(Math.max(totaal - 1, 0)) })
          return t('presentatie.stapFase', { nu: String(nu - 1), totaal: String(totaal - 1), naam: faseNaam(fase) })
        },
        keys: t('presentatie.toetsen'),
      }}
      renderStep={(i, gegevens) => {
        if (i === 0) return <Overzicht plan={plan} />
        const fase = plan.fasen[i - 1]
        if (!fase) return null
        return <FaseSlide key={fase.id} fase={fase} nummer={i} gegevens={gegevens} contacten={plan.contacten.filter((c) => c.faseIds.includes(fase.id))} />
      }}
    />
  )
}
