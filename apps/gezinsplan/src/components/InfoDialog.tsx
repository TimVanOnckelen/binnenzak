import { useEffect, useRef } from 'react'
import { IDB_DATABASES } from '../usePlanStore'
import { TEXT_SHARED_LOGOUT } from './texts'

/** Modus "gedeeld toestel" (#13): null in de gewone modus. */
type SharedInfo = { idleMinutes: number } | null

export type InfoTab = 'over' | 'privacy' | 'cookies'

/** Who offers Gezinsplan; shown in the statements and on the About tab. */
const PUBLISHER = {
  name: 'Tim Van Onckelen',
  company: 'XeWeb',
  website: 'https://xeweb.be',
  websiteLabel: 'xeweb.be',
  street: 'Seraphin De Grootestraat 97',
  city: '2100 Deurne',
  companyNumber: 'BE 0672.654.319',
}
const LAST_UPDATED = '14 december 2026'

export function InfoDialog({
  tab,
  onTab,
  onClose,
  onWipe,
  shared = null,
}: {
  tab: InfoTab | null
  onTab: (tab: InfoTab) => void
  onClose: () => void
  onWipe: () => void
  shared?: SharedInfo
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (tab && !d.open) d.showModal()
    if (!tab && d.open) d.close()
  }, [tab])

  return (
    <dialog ref={ref} className="info" onClose={onClose} aria-labelledby="info-title">
      <div className="info-head">
        <div role="tablist" aria-label="Informatie">
          {(
            [
              ['over', 'Over'],
              ['privacy', 'Privacyverklaring'],
              ['cookies', 'Cookieverklaring'],
            ] as const
          ).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => onTab(key)}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn" aria-label="Sluiten" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="info-body">
        {tab === 'over' && <About />}
        {tab === 'privacy' && <Privacy onWipe={onWipe} shared={shared} />}
        {tab === 'cookies' && <Cookies onWipe={onWipe} shared={shared} />}
      </div>
    </dialog>
  )
}

function About() {
  return (
    <article>
      <h1 id="info-title">Over Gezinsplan</h1>
      <p>
        Gezinsplan helpt hulpverleners (jeugd- en gezinscoaches, maatschappelijk werkers, …) om samen met een jongere of
        gezin snel een overzichtelijk plan te maken per levensdomein, en dat af te drukken of als afbeelding te bewaren.
      </p>
      <h2>Zo werkt het</h2>
      <ul>
        <li><strong>Overzicht</strong> toont het hele plan als één document. Klik op een tekst om hem te bewerken.</li>
        <li><strong>Stap voor stap</strong> loopt domein per domein door, met hulpvragen. Handig tijdens een gesprek.</li>
        <li>Rechts zie je altijd hoe het plan op papier komt. De kaarten schikken zich vanzelf.</li>
        <li>Ctrl+Z maakt ongedaan, Ctrl+Shift+Z doet opnieuw.</li>
        <li>Alt+Shift+M springt naar de nieuwste melding. Sluit je ze, dan ga je terug naar waar je was.</li>
      </ul>
      <h2>Wie maakt dit?</h2>
      <p>
        Gezinsplan is een hobbyproject van Tim Van Onckelen (XeWeb). Het is gratis te gebruiken, zonder formele
        ondersteuning en op eigen risico.
      </p>
      <PublisherAddress />
    </article>
  )
}

function PublisherAddress() {
  return (
    <address className="publisher">
      {PUBLISHER.name} – {PUBLISHER.company}
      <br />
      {PUBLISHER.street}, {PUBLISHER.city}
      <br />
      Ondernemingsnummer {PUBLISHER.companyNumber}
      <br />
      <a href={PUBLISHER.website} target="_blank" rel="noopener noreferrer">
        {PUBLISHER.websiteLabel}
      </a>
    </address>
  )
}

function Contact() {
  return (
    <>
      <h2>Wie biedt Gezinsplan aan?</h2>
      <PublisherAddress />
      <p>Vragen over deze verklaring? Neem contact op via de website hierboven.</p>
    </>
  )
}

const minutes = (n: number) => (n === 1 ? '1 minuut' : `${n} minuten`)

/** Uitleg over de modus "gedeeld toestel". Altijd in de verklaring, met de stand van dit toestel. */
function SharedDeviceSection({ shared }: { shared: SharedInfo }) {
  return (
    <>
      <h2>Gedeelde toestellen</h2>
      <p>
        Een organisatie kan Gezinsplan instellen als <strong>gedeeld toestel</strong>, bijvoorbeeld voor een pc in een
        leefgroep of teamlokaal. Gezinsplan bewaart dan niets op het toestel: het plan blijft alleen in het geheugen
        van het tabblad. Bij de start wordt alles gewist wat er nog van Gezinsplan stond. Bij afmelden wordt alles
        gewist, ook in de andere open tabbladen van Gezinsplan. Na een tijd zonder activiteit en bij het sluiten wordt
        het tabblad gewist. De gebruiker kan dat niet uitzetten.
      </p>
      {shared ? (
        <p>
          <strong>Dit toestel is door je organisatie ingesteld als gedeeld toestel.</strong> Na{' '}
          {minutes(shared.idleMinutes)} zonder activiteit wordt alles gewist, met een waarschuwing vooraf. Bewaar je
          plan als bestand als je het later nog nodig hebt. Een bestand of afdruk die je maakt, blijft wel staan waar
          je die bewaarde (bijvoorbeeld in Downloads).
        </p>
      ) : (
        <p>Dit toestel is niet ingesteld als gedeeld toestel.</p>
      )}
    </>
  )
}

function Privacy({ onWipe, shared }: { onWipe: () => void; shared: SharedInfo }) {
  return (
    <article>
      <h1 id="info-title">Privacyverklaring</h1>
      <p className="muted">Laatst bijgewerkt: {LAST_UPDATED}</p>

      <p className="lead">
        <strong>Kort gezegd: wij slaan geen gegevens op.</strong> Wat je in een plan schrijft, blijft op jouw toestel.
        De gegevens zijn van jou; Gezinsplan is enkel het hulpmiddel om ze vorm te geven.
      </p>

      <h2>Wat er met je plan gebeurt</h2>
      <ul>
        <li>Gezinsplan draait volledig in je browser. Er is geen account, geen server-database en geen opslag in de cloud.</li>
        <li>De inhoud van je plan (namen, foto’s, notities) wordt <strong>nooit naar ons of naar derden verstuurd</strong>.</li>
        {shared ? (
          <li>
            Op dit gedeelde toestel blijft het plan alleen in het geheugen van dit tabblad. Er wordt niets in de lokale
            opslag van het toestel bewaard. Zie hieronder bij <em>Gedeelde toestellen</em>.
          </li>
        ) : (
          <li>
            Om je werk niet kwijt te raken, bewaart je browser het plan in de <em>lokale opslag</em> (IndexedDB) van dit
            toestel, <strong>versleuteld</strong> met een sleutel die alleen op dit toestel staat. Een losse kopie van de
            gegevens zonder die sleutel is niet te lezen. Zonder passkey staat de sleutel wel in hetzelfde
            browserprofiel: een volledige kopie van de schijf of het profiel kan ze bevatten. Met een passkey is het plan
            beter beschermd. Zie hieronder en in de cookieverklaring voor de details.
          </li>
        )}
        <li>
          Afdrukken, exporteren (PNG, SVG) en bewaren als <code>.binnenzak</code>-bestand gebeuren lokaal. Het bestand
          komt terecht waar jij het opslaat. Oudere <code>.gpl</code>-bestanden kun je nog openen.
        </li>
      </ul>

      <h2>Wat wij wel en niet doen</h2>
      <ul>
        <li>Geen analytics, geen tracking, geen advertenties, geen profilering.</li>
        <li>Geen lettertypen, scripts of andere onderdelen van externe diensten: alles wordt van deze website zelf geladen.</li>
        <li>
          Zoals bij elke website wordt de app aangeboden via een hostingdienst: Bunny.net (BunnyWay d.o.o., Slovenië),
          met servers in de Europese Unie. Bij het openen van de pagina verwerkt die de technische gegevens die elk
          websitebezoek meebrengt, zoals je IP-adres en browsertype, om de pagina te kunnen leveren. De inhoud van je
          plan zit daar nooit bij.
        </li>
        <li>
          Afbeeldingen van een internetadres worden niet geladen. Een afbeelding die je toevoegt, wordt in het plan
          zelf bewaard.
        </li>
      </ul>

      <h2>Jouw verantwoordelijkheid</h2>
      <p>
        Omdat de gegevens niet naar ons gaan, verwerken wij geen persoonsgegevens uit je plannen. Jij, of de organisatie
        waarvoor je werkt, beslist wat je invult, met wie je het deelt en hoe lang je het bewaart. Plannen bevatten vaak
        gevoelige informatie over minderjarigen. Een paar tips:
      </p>
      <ul>
        <li>Werk je op een gedeelde computer? Wis de gegevens van dit toestel als je klaar bent.</li>
        <li>
          Een gewoon <code>.binnenzak</code>-bestand (en een ouder <code>.gpl</code>-bestand) is <strong>niet
          versleuteld</strong>: wie het bestand heeft, kan het lezen. Gaat een bestand het toestel uit (mail, USB-stick),
          kies dan <em>Bestand &gt; Exporteren als versleuteld bestand</em>. Wie het opent, heeft dan de wachtwoordzin
          nodig. Geef die zin nooit mee in dezelfde mail. Wij kunnen een vergeten zin niet herstellen.
        </li>
        <li>Volg de regels van je organisatie over het delen van afdrukken en afbeeldingen.</li>
      </ul>

      {!shared && <EncryptionLimits />}

      <SharedDeviceSection shared={shared} />

      <h2>Je gegevens wissen</h2>
      <p>Je kunt alles wat Gezinsplan op dit toestel bewaart in één keer wissen. Dit kan niet ongedaan gemaakt worden.</p>
      <button type="button" className="btn btn-danger" onClick={onWipe}>
        {shared ? TEXT_SHARED_LOGOUT : 'Gegevens van dit toestel wissen'}
      </button>

      <Contact />
    </article>
  )
}

/**
 * De eerlijke grenzen van de versleuteling (#12, spec versleuteling.md §1.2), in begrijpelijke
 * taal. Waarom zo uitgebreid: wie een plan over een gezin bewaart, moet weten waar de bescherming
 * ophoudt, niet alleen dat ze er is (ADR-0004).
 */
function EncryptionLimits() {
  return (
    <>
      <h2>Wat de versleuteling wel en niet doet</h2>
      <p>Het plan op dit toestel is altijd versleuteld. Dat beschermt tegen iemand die een losse kopie van de gegevens meeneemt zonder de sleutel. Met een passkey is het plan ook beschermd als iemand het volledige browserprofiel of een back-up van het toestel meeneemt. Het beschermt niet tegen alles:</p>
      <ul>
        <li>
          Wie met <strong>hetzelfde browserprofiel</strong> op dit toestel werkt, ziet het plan gewoon: Gezinsplan opent het
          vanzelf. Wil je dat niet, zet dan <em>Ontgrendelen met passkey</em> aan (Windows Hello, Touch ID, Face ID of de
          pincode van je toestel), of gebruik een eigen gebruikersaccount op het toestel.
        </li>
        <li>
          Zonder passkey staat de sleutel ook in de opslag van de browser. Iemand die het volledige browserprofiel kopieert
          en er veel moeite in steekt, kan ze mogelijk terugvinden. Met een passkey staat de sleutel niet op het toestel.
        </li>
        <li>
          Schadelijke software of een browserextensie die de pagina kan lezen, kan ook wat jij op het scherm ziet. Daar
          helpt versleuteling niet tegen; houd je toestel en browser bijgewerkt.
        </li>
        <li>
          Een zwakke wachtwoordzin voor een bestand is te raden. Kies er een van minstens vier losse woorden.
        </li>
        <li>
          De naam en de grootte van een bestand, en wanneer het gemaakt en gewijzigd werd, blijven zichtbaar.
        </li>
        <li>
          Er is <strong>geen herstel</strong>. Verlies je de passkey, wis je de browsergegevens of vergeet je de
          wachtwoordzin, dan kan niemand het plan nog openen, ook wij niet. Bewaar daarom regelmatig een bestand.
        </li>
      </ul>
    </>
  )
}

function Cookies({ onWipe, shared }: { onWipe: () => void; shared: SharedInfo }) {
  return (
    <article>
      <h1 id="info-title">Cookieverklaring</h1>
      <p className="muted">Laatst bijgewerkt: {LAST_UPDATED}</p>

      <p className="lead">
        <strong>Gezinsplan gebruikt geen cookies.</strong> Niet van onszelf en niet van anderen: geen analytische,
        tracking- of advertentiecookies.
      </p>

      <h2>Lokale opslag</h2>
      {shared && (
        <p>
          <strong>Op dit gedeelde toestel bewaart Gezinsplan niets van wat hieronder staat.</strong> Het plan en de
          instellingen blijven alleen in het geheugen van het tabblad, en worden gewist bij afmelden, na een tijd zonder
          activiteit en bij het sluiten.
        </p>
      )}
      <p>
        Wel bewaart je browser een paar gegevens in de lokale opslag van dit toestel. Die worden nooit verstuurd, ook
        niet naar ons. Ze zijn strikt nodig om de app te laten doen wat je vraagt, namelijk je werk bewaren. Daarom
        vragen we geen toestemming en tonen we geen cookiebanner.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Naam</th>
              <th>Waar</th>
              <th>Wat</th>
              <th>Hoe lang</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><code>{IDB_DATABASES[0]}</code></td>
              <td>IndexedDB</td>
              <td>
                Het plan waaraan je werkt, zodat het er nog is als je de pagina opnieuw opent. Kon een bewaard plan niet
                geopend worden, of stond er nog een ouder plan van een vorige versie, dan staat hier ook een kopie ervan,
                zodat er niets verloren gaat. Gezinsplan meldt zo'n kopie bij elke start, tot je ze verwijdert.
              </td>
              <td>Het plan: tot je het wist. Een kopie: tot je ze verwijdert of alles wist.</td>
            </tr>
            <tr>
              <td><code>{IDB_DATABASES[1]}</code></td>
              <td>IndexedDB</td>
              <td>
                De sleutel waarmee het plan op dit toestel versleuteld is (of, met een passkey, een versie die alleen je
                passkey kan openen). Bevat niets uit je plan.
              </td>
              <td>Tot je de sitegegevens van je browser wist</td>
            </tr>
            <tr>
              <td><code>gezinsplan_page_size</code></td>
              <td>localStorage</td>
              <td>Je gekozen papierformaat (A4 of A3).</td>
              <td>Tot je het wist</td>
            </tr>
            <tr>
              <td><code>gezinsplan_page_orientation</code></td>
              <td>localStorage</td>
              <td>Je gekozen oriëntatie (liggend of staand).</td>
              <td>Tot je het wist</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p>
        Een oudere versie van Gezinsplan bewaarde het plan in <em>localStorage</em>, onder <code>gezinsplan_document</code>{' '}
        of <code>gezinsplan_autosave</code>. Bij de eerste start zet Gezinsplan dat eenmalig over naar IndexedDB en wist het
        die sleutels. Wissen hieronder verwijdert alles.
      </p>

      <h2>Wissen</h2>
      <p>
        Gebruik de knop hieronder, of wis de sitegegevens via de instellingen van je browser. Een privévenster bewaart
        niets meer nadat je het sluit.
      </p>
      <button type="button" className="btn btn-danger" onClick={onWipe}>
        {shared ? TEXT_SHARED_LOGOUT : 'Gegevens van dit toestel wissen'}
      </button>

      <Contact />
    </article>
  )
}
