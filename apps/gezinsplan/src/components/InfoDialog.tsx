import { Button } from '@binnenzak/ui'
import { HANDOFF_KEY, SETTING_KEYS } from '@binnenzak/core'
import { t, formatDate } from '../i18n'
import { Rich } from '../i18n/Rich'
import { useEffect, useRef } from 'react'
import { IDB_DATABASES, LOCAL_STORAGE_KEYS } from '../usePlanStore'
import { DOCUMENT_KEY, LEGACY_KEY } from '../format/storageMigration'
import { textSharedLogout } from './texts'
import { LICENSE_SHARED_KEY } from '../deviceMode'
import { PASSKEY_OFF_FLAG } from '../keyring'
import { NoticeSlot } from './Notice'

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
        <div role="tablist" aria-label={t('infoDialog.t01')}>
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
        <Button variant="icon" aria-label={t('infoDialog.t02')} onClick={onClose}>
          ×
        </Button>
      </div>
      {/* Een modaal venster maakt de rest van de pagina inert, ook de meldingen: zolang het open is,
          staan ze hier (WCAG 4.1.3, 2.4.3). Bij sluiten verhuizen ze terug naar de pagina. */}
      {tab && <NoticeSlot />}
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

function Cookies({ onWipe, shared }: { onWipe: () => void; shared: SharedInfo }) {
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
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('infoDialog.t34')}</th>
              <th>{t('infoDialog.t35')}</th>
              <th>{t('infoDialog.t36')}</th>
              <th>{t('infoDialog.t37')}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><code>{IDB_DATABASES[0]}</code></td>
              <td>{t('techniek.indexedDB')}</td>
              <td>
                {t('infoDialog.t38')}</td>
              <td>{t('infoDialog.t39')}</td>
            </tr>
            <tr>
              <td><code>{IDB_DATABASES[1]}</code></td>
              <td>{t('techniek.indexedDB')}</td>
              <td>{t('versleuteling.info.sleutelDoel')}</td>
              <td>{t('versleuteling.info.sleutelDuur')}</td>
            </tr>
            <tr>
              <td><code>{IDB_DATABASES[2]}</code></td>
              <td>{t('techniek.indexedDB')}</td>
              <td>{t('infoDialog.recentDoel')}</td>
              <td>{t('infoDialog.recentDuur')}</td>
            </tr>
            <tr>
              <td><code>{LOCAL_STORAGE_KEYS[0]}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('infoDialog.t40')}</td>
              <td>{t('infoDialog.t43')}</td>
            </tr>
            <tr>
              <td><code>{LOCAL_STORAGE_KEYS[1]}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('infoDialog.t44')}</td>
              <td>{t('infoDialog.t43')}</td>
            </tr>
            <tr>
              <td><code>{LOCAL_STORAGE_KEYS[2]}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('infoDialog.t41')}</td>
              <td>{t('infoDialog.t42')}</td>
            </tr>
            <tr>
              <td><code>{LOCAL_STORAGE_KEYS[3]}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('licentie.cookieDoel')}</td>
              <td>{t('licentie.cookieDuur')}</td>
            </tr>
            <tr>
              <td><code>{SETTING_KEYS.thema}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('infoDialog.themaDoel')}</td>
              <td>{t('infoDialog.instellingDuur')}</td>
            </tr>
            <tr>
              <td><code>{SETTING_KEYS.opslag}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('infoDialog.opslagDoel')}</td>
              <td>{t('infoDialog.instellingDuur')}</td>
            </tr>
            <tr>
              <td><code>{SETTING_KEYS.gebruik}</code></td>
              <td>{t('techniek.localStorage')}</td>
              <td>{t('infoDialog.gebruikDoel')}</td>
              <td>{t('infoDialog.instellingDuur')}</td>
            </tr>
            <tr>
              <td><code>{HANDOFF_KEY}</code></td>
              <td>{t('techniek.sessionStorage')}</td>
              <td>{t('infoDialog.overdrachtDoel')}</td>
              <td>{t('infoDialog.overdrachtDuur')}</td>
            </tr>
            <tr>
              <td><code>{LICENSE_SHARED_KEY}</code></td>
              <td>{t('techniek.sessionStorage')}</td>
              <td>{t('licentie.gedeeldDoel')}</td>
              <td>{t('licentie.gedeeldDuur')}</td>
            </tr>
            <tr>
              <td><code>{PASSKEY_OFF_FLAG}</code></td>
              <td>{t('techniek.sessionStorage')}</td>
              <td>{t('versleuteling.passkeyUitVlagDoel')}</td>
              <td>{t('versleuteling.passkeyUitVlagDuur')}</td>
            </tr>
          </tbody>
        </table>
      </div>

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
