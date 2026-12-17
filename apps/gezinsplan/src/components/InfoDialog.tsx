import { Button, InfoDialogFrame, StorageTable, type StorageRow } from '@binnenzak/ui'
import { HANDOFF_KEY, SETTING_KEYS } from '@binnenzak/core'
import { t, formatDate } from '../i18n'
import { Rich } from '../i18n/Rich'
import { IDB_DATABASES, LOCAL_STORAGE_KEYS } from '../usePlanStore'
import { DOCUMENT_KEY, LEGACY_KEY } from '../format/storageMigration'
import { textSharedLogout } from './texts'
import { LICENSE_SHARED_KEY } from '../deviceMode'
import { PASSKEY_OFF_FLAG } from '../keyring'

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
const LAST_UPDATED = new Date(2026, 11, 14)

/**
 * Wat de app in de browser bewaart, voor de cookieverklaring: de databases en de sleutels als
 * parameter, zodat het kader ook voor andere apps werkt. De standaard is wat Gezinsplan zelf schrijft.
 */
export interface InfoStorage {
  databases: readonly string[]
  localKeys: readonly string[]
}
const GEZINSPLAN_STORAGE: InfoStorage = { databases: IDB_DATABASES, localKeys: LOCAL_STORAGE_KEYS }

export function InfoDialog({
  tab,
  onTab,
  onClose,
  onWipe,
  shared = null,
  storage = GEZINSPLAN_STORAGE,
}: {
  tab: InfoTab | null
  onTab: (tab: InfoTab) => void
  onClose: () => void
  onWipe: () => void
  shared?: SharedInfo
  storage?: InfoStorage
}) {
  return (
    <InfoDialogFrame
      tab={tab}
      tabs={[
        ['over', t('infoDialog.tabOver')],
        ['privacy', t('infoDialog.tabPrivacy')],
        ['cookies', t('infoDialog.tabCookies')],
      ]}
      tablistLabel={t('infoDialog.t01')}
      closeLabel={t('infoDialog.t02')}
      onTab={onTab}
      onClose={onClose}
    >
      {tab === 'over' && <About />}
      {tab === 'privacy' && <Privacy onWipe={onWipe} shared={shared} />}
      {tab === 'cookies' && <Cookies onWipe={onWipe} shared={shared} storage={storage} />}
    </InfoDialogFrame>
  )
}

function About() {
  return (
    <article>
      <h1 id="info-title">{t('infoDialog.t03')}</h1>
      <p>
        {t('infoDialog.t04')}</p>
      <h2>{t('infoDialog.t05')}</h2>
      <ul>
        <li><Rich id="infoDialog.t55" /></li>
        <li><Rich id="infoDialog.t56" /></li>
        <li>{t('infoDialog.t06')}</li>
        <li>{t('infoDialog.t07')}</li>
        <li>{t('infoDialog.t08')}</li>
      </ul>
      <h2>{t('infoDialog.t09')}</h2>
      <p>
        {t('infoDialog.t10')}</p>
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
      {t('infoDialog.t11')} {PUBLISHER.companyNumber}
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
      <h2>{t('infoDialog.t12')}</h2>
      <PublisherAddress />
      <p>{t('infoDialog.t13')}</p>
    </>
  )
}

const minutes = (n: number) => t('melding.minuten', { n })

/** Uitleg over de modus "gedeeld toestel". Altijd in de verklaring, met de stand van dit toestel. */
function SharedDeviceSection({ shared }: { shared: SharedInfo }) {
  return (
    <>
      <h2>{t('infoDialog.t14')}</h2>
      <p>
        <Rich id="infoDialog.t47" /></p>
      {shared ? (
        <p>
          <Rich id="infoDialog.t48" params={{ minuten: minutes(shared.idleMinutes) }} /></p>
      ) : (
        <p>{t('infoDialog.t15')}</p>
      )}
    </>
  )
}

function Privacy({ onWipe, shared }: { onWipe: () => void; shared: SharedInfo }) {
  return (
    <article>
      <h1 id="info-title">{t('infoDialog.t16')}</h1>
      <p className="muted">{t('infoDialog.t17', { datum: formatDate(LAST_UPDATED) })}</p>

      <p className="lead">
        <Rich id="infoDialog.t57" /></p>

      <h2>{t('infoDialog.t18')}</h2>
      <ul>
        <li>{t('infoDialog.t19')}</li>
        <li><Rich id="infoDialog.t49" /></li>
        {shared ? (
          <li>
            <Rich id="infoDialog.t50" params={{ onderdeel: t('infoDialog.t14') }} />
          </li>
        ) : (
          <li>
            <Rich id="infoDialog.t51" /></li>
        )}
        <li>
          <Rich id="infoDialog.t52" /></li>
      </ul>

      <h2>{t('infoDialog.t20')}</h2>
      <ul>
        <li>{t('infoDialog.t21')}</li>
        <li>{t('infoDialog.t22')}</li>
        <li>
          {t('infoDialog.t23')}</li>
        <li>
          {t('infoDialog.t24')}</li>
      </ul>

      <h2>{t('infoDialog.t25')}</h2>
      <p>
        {t('infoDialog.t26')}</p>
      <ul>
        <li>{t('infoDialog.t27')}</li>
        <li>
          <Rich id="infoDialog.t53" /></li>
        <li>{t('infoDialog.t28')}</li>
      </ul>

      {!shared && <EncryptionLimits />}

      <SharedDeviceSection shared={shared} />

      <h2>{t('infoDialog.t29')}</h2>
      <p>{t('infoDialog.t30')}</p>
      <Button variant="danger" onClick={onWipe}>
        {shared ? textSharedLogout() : t('app.toestelWissen')}
      </Button>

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
      <h2>{t('versleuteling.info.titel')}</h2>
      <p>{t('versleuteling.info.intro')}</p>
      <ul>
        <li><Rich id="versleuteling.info.profiel" /></li>
        <li>{t('versleuteling.info.sleutelInProfiel')}</li>
        <li>{t('versleuteling.info.schadelijk')}</li>
        <li>{t('versleuteling.info.zwakkeZin')}</li>
        <li>{t('versleuteling.info.metadata')}</li>
        <li><Rich id="versleuteling.info.geenHerstel" /></li>
      </ul>
    </>
  )
}

/** De rijen van de tabel: de databases en sleutels uit `storage`, daarna de gedeelde instellingen en sessiesleutels. */
function storageRows({ databases: db, localKeys: ls }: InfoStorage): StorageRow[] {
  const idb = t('techniek.indexedDB')
  const local = t('techniek.localStorage')
  const session = t('techniek.sessionStorage')
  return [
    { name: db[0], kind: idb, purpose: t('infoDialog.t38'), duration: t('infoDialog.t39') },
    { name: db[1], kind: idb, purpose: t('versleuteling.info.sleutelDoel'), duration: t('versleuteling.info.sleutelDuur') },
    { name: db[2], kind: idb, purpose: t('infoDialog.recentDoel'), duration: t('infoDialog.recentDuur') },
    { name: ls[0], kind: local, purpose: t('infoDialog.t40'), duration: t('infoDialog.t43') },
    { name: ls[1], kind: local, purpose: t('infoDialog.t44'), duration: t('infoDialog.t43') },
    { name: ls[2], kind: local, purpose: t('infoDialog.t41'), duration: t('infoDialog.t42') },
    { name: ls[3], kind: local, purpose: t('licentie.cookieDoel'), duration: t('licentie.cookieDuur') },
    { name: SETTING_KEYS.thema, kind: local, purpose: t('infoDialog.themaDoel'), duration: t('infoDialog.instellingDuur') },
    { name: SETTING_KEYS.opslag, kind: local, purpose: t('infoDialog.opslagDoel'), duration: t('infoDialog.instellingDuur') },
    { name: SETTING_KEYS.gebruik, kind: local, purpose: t('infoDialog.gebruikDoel'), duration: t('infoDialog.instellingDuur') },
    { name: HANDOFF_KEY, kind: session, purpose: t('infoDialog.overdrachtDoel'), duration: t('infoDialog.overdrachtDuur') },
    { name: LICENSE_SHARED_KEY, kind: session, purpose: t('licentie.gedeeldDoel'), duration: t('licentie.gedeeldDuur') },
    { name: PASSKEY_OFF_FLAG, kind: session, purpose: t('versleuteling.passkeyUitVlagDoel'), duration: t('versleuteling.passkeyUitVlagDuur') },
  ]
}

function Cookies({ onWipe, shared, storage }: { onWipe: () => void; shared: SharedInfo; storage: InfoStorage }) {
  return (
    <article>
      <h1 id="info-title">{t('infoDialog.t31')}</h1>
      <p className="muted">{t('infoDialog.t17', { datum: formatDate(LAST_UPDATED) })}</p>

      <p className="lead">
        <Rich id="infoDialog.t58" /></p>

      <h2>{t('infoDialog.t32')}</h2>
      {shared && (
        <p>
          <Rich id="infoDialog.t59" /></p>
      )}
      <p>
        {t('infoDialog.t33')}</p>
      <StorageTable rows={storageRows(storage)} texts={{ name: t('infoDialog.t34'), kind: t('infoDialog.t35'), purpose: t('infoDialog.t36'), duration: t('infoDialog.t37') }} />

      <p>
        <Rich
          id="infoDialog.t54"
          params={{ opslag: t('techniek.localStorage'), sleutel1: DOCUMENT_KEY, sleutel2: LEGACY_KEY }}
        />
      </p>

      <h2>{t('infoDialog.t45')}</h2>
      <p>
        {t('infoDialog.t46')}</p>
      <Button variant="danger" onClick={onWipe}>
        {shared ? textSharedLogout() : t('app.toestelWissen')}
      </Button>

      <Contact />
    </article>
  )
}
