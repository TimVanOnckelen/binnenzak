import { Button } from '@binnenzak/ui'
import { t, formatDate } from '../i18n'
import { useEffect, useRef } from 'react'
import { IDB_DATABASES, LOCAL_STORAGE_KEYS } from '../usePlanStore'
import { DOCUMENT_KEY, LEGACY_KEY } from '../format/storageMigration'
import { textSharedLogout } from './texts'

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
const LAST_UPDATED = formatDate(new Date(2026, 11, 14))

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
        <div role="tablist" aria-label={t('infoDialog.informatie')}>
          {(
            [
              ['over', t('infoDialog.tabOver')],
              ['privacy', t('infoDialog.tabPrivacy')],
              ['cookies', t('infoDialog.tabCookies')],
            ] as const
          ).map(([key, label]) => (
            <Button variant="bare" key={key} role="tab" aria-selected={tab === key} onClick={() => onTab(key)}>
              {label}
            </Button>
          ))}
        </div>
        <Button variant="icon" aria-label={t('infoDialog.sluiten')} onClick={onClose}>
          ×
        </Button>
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
      <h1 id="info-title">{t('infoDialog.overGezinsplan')}</h1>
      <p>
        {t('infoDialog.gezinsplanHelptHulpverlenersJeugdEn')}</p>
      <h2>{t('infoDialog.zoWerktHet')}</h2>
      <ul>
        <li><strong>{t('infoDialog.overzicht')}</strong> {t('infoDialog.toontHetHelePlanAls')}</li>
        <li><strong>{t('infoDialog.stapVoorStap')}</strong> {t('infoDialog.looptDomeinPerDomeinDoor')}</li>
        <li>{t('infoDialog.rechtsZieJeAltijdHoe')}</li>
        <li>{t('infoDialog.ctrlZMaaktOngedaanCtrl')}</li>
        <li>{t('infoDialog.altShiftMSpringtNaar')}</li>
      </ul>
      <h2>{t('infoDialog.wieMaaktDit')}</h2>
      <p>
        {t('infoDialog.gezinsplanIsEenHobbyprojectVan')}</p>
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
      {t('infoDialog.ondernemingsnummer')} {PUBLISHER.companyNumber}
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
      <h2>{t('infoDialog.wieBiedtGezinsplanAan')}</h2>
      <PublisherAddress />
      <p>{t('infoDialog.vragenOverDezeVerklaringNeem')}</p>
    </>
  )
}

const minutes = (n: number) => t('melding.minuten', { n })

/** Uitleg over de modus "gedeeld toestel". Altijd in de verklaring, met de stand van dit toestel. */
function SharedDeviceSection({ shared }: { shared: SharedInfo }) {
  return (
    <>
      <h2>{t('infoDialog.gedeeldeToestellen')}</h2>
      <p>
        {t('infoDialog.eenOrganisatieKanGezinsplanInstellen')} <strong>{t('infoDialog.gedeeldToestel')}</strong>{t('infoDialog.bijvoorbeeldVoorEenPcIn')}</p>
      {shared ? (
        <p>
          <strong>{t('infoDialog.ditToestelIsDoorJe')}</strong> {t('infoDialog.na')}{' '}
          {minutes(shared.idleMinutes)} {t('infoDialog.zonderActiviteitWordtAllesGewist')}</p>
      ) : (
        <p>{t('infoDialog.ditToestelIsNietIngesteld')}</p>
      )}
    </>
  )
}

function Privacy({ onWipe, shared }: { onWipe: () => void; shared: SharedInfo }) {
  return (
    <article>
      <h1 id="info-title">{t('infoDialog.privacyverklaring')}</h1>
      <p className="muted">{t('infoDialog.laatstBijgewerkt')} {LAST_UPDATED}</p>

      <p className="lead">
        <strong>{t('infoDialog.kortGezegdWijSlaanGeen')}</strong> {t('infoDialog.watJeInEenPlan')}</p>

      <h2>{t('infoDialog.watErMetJePlan')}</h2>
      <ul>
        <li>{t('infoDialog.gezinsplanDraaitVolledigInJe')}</li>
        <li>{t('infoDialog.deInhoudVanJePlan')} <strong>{t('infoDialog.nooitNaarOnsOfNaar')}</strong>.</li>
        {shared ? (
          <li>
            {t('infoDialog.opDitGedeeldeToestelBlijft')} <em>{t('infoDialog.gedeeldeToestellen')}</em>.
          </li>
        ) : (
          <li>
            {t('infoDialog.omJeWerkNietKwijt')} <em>{t('infoDialog.lokaleOpslag')}</em> {t('infoDialog.indexeddbVanDitToestelAlleen')}</li>
        )}
        <li>
          {t('infoDialog.afdrukkenExporterenPngSvgEn')} <code>{t('infoDialog.binnenzak')}</code>{t('infoDialog.bestandGebeurenLokaalHetBestand')} <code>{t('infoDialog.gpl')}</code>{t('infoDialog.bestandenKunJeNogOpenen')}</li>
      </ul>

      <h2>{t('infoDialog.watWijWelEnNiet')}</h2>
      <ul>
        <li>{t('infoDialog.geenAnalyticsGeenTrackingGeen')}</li>
        <li>{t('infoDialog.geenLettertypenScriptsOfAndere')}</li>
        <li>
          {t('infoDialog.zoalsBijElkeWebsiteWordt')}</li>
        <li>
          {t('infoDialog.afbeeldingenVanEenInternetadresWorden')}</li>
      </ul>

      <h2>{t('infoDialog.jouwVerantwoordelijkheid')}</h2>
      <p>
        {t('infoDialog.omdatDeGegevensNietNaar')}</p>
      <ul>
        <li>{t('infoDialog.werkJeOpEenGedeelde')}</li>
        <li>
          {t('infoDialog.een')} <code>{t('infoDialog.binnenzak')}</code>{t('infoDialog.bestandEnEenOuder')} <code>{t('infoDialog.gpl')}</code>{t('infoDialog.bestandIs')} <strong>{t('infoDialog.nietVersleuteld')}</strong>{t('infoDialog.wieHetBestandHeeftKan')}</li>
        <li>{t('infoDialog.volgDeRegelsVanJe')}</li>
      </ul>

      <SharedDeviceSection shared={shared} />

      <h2>{t('infoDialog.jeGegevensWissen')}</h2>
      <p>{t('infoDialog.jeKuntAllesWatGezinsplan')}</p>
      <Button variant="danger" onClick={onWipe}>
        {shared ? textSharedLogout() : t('app.gegevensVanDitToestelWissen')}
      </Button>

      <Contact />
    </article>
  )
}

function Cookies({ onWipe, shared }: { onWipe: () => void; shared: SharedInfo }) {
  return (
    <article>
      <h1 id="info-title">{t('infoDialog.cookieverklaring')}</h1>
      <p className="muted">{t('infoDialog.laatstBijgewerkt')} {LAST_UPDATED}</p>

      <p className="lead">
        <strong>{t('infoDialog.gezinsplanGebruiktGeenCookies')}</strong> {t('infoDialog.nietVanOnszelfEnNiet')}</p>

      <h2>{t('infoDialog.lokaleOpslag2')}</h2>
      {shared && (
        <p>
          <strong>{t('infoDialog.opDitGedeeldeToestelBewaart')}</strong> {t('infoDialog.hetPlanEnDeInstellingen')}</p>
      )}
      <p>
        {t('infoDialog.welBewaartJeBrowserEen')}</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('infoDialog.naam')}</th>
              <th>{t('infoDialog.waar')}</th>
              <th>{t('infoDialog.wat')}</th>
              <th>{t('infoDialog.hoeLang')}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><code>{IDB_DATABASES[0]}</code></td>
              <td>{t('techniek.indexedDB')}</td>
              <td>
                {t('infoDialog.hetPlanWaaraanJeWerkt')}</td>
              <td>{t('infoDialog.hetPlanTotJeHet')}</td>
            </tr>
            <tr>
              <td><code>{LOCAL_STORAGE_KEYS[0]}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('infoDialog.jeGekozenPapierformaatA4Of')}</td>
              <td>{t('infoDialog.totJeHetWist')}</td>
            </tr>
            <tr>
              <td><code>{LOCAL_STORAGE_KEYS[1]}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('infoDialog.jeGekozenOrientatieLiggendOf')}</td>
              <td>{t('infoDialog.totJeHetWist')}</td>
            </tr>
            <tr>
              <td><code>{LOCAL_STORAGE_KEYS[2]}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('infoDialog.hetMomentVanJeEersteWijzigingZonderBackup')}</td>
              <td>{t('infoDialog.totJeEenBackupMaaktOfHet')}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p>
        {t('infoDialog.eenOudereVersieVanGezinsplan')} <em>{t('techniek.localStorage')}</em>{t('infoDialog.onder')} <code>{DOCUMENT_KEY}</code>{' '}
        {t('infoDialog.of')} <code>{LEGACY_KEY}</code>{t('infoDialog.bijDeEersteStartZet')}</p>

      <h2>{t('infoDialog.wissen')}</h2>
      <p>
        {t('infoDialog.gebruikDeKnopHieronderOf')}</p>
      <Button variant="danger" onClick={onWipe}>
        {shared ? textSharedLogout() : t('app.gegevensVanDitToestelWissen')}
      </Button>

      <Contact />
    </article>
  )
}
