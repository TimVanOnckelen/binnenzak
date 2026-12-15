import { useEffect, useRef, useState } from 'react'
import type { DevicePolicy, Gebruik, SettingsStore, WipeResult } from '@binnenzak/core'
import { AppHeader, AppHeaderFill, Button } from '@binnenzak/ui'
import { APPS, type AppEntry } from './apps'
import { formatDate, t } from './i18n'
import { IdleWarning } from './IdleWarning'
import { Kiesscherm } from './Kiesscherm'
import { moetKiezen } from './kiezen'
import type { MutableModeSource } from './policy'
import { RecentList, type RecentListProps } from './RecentList'
import { useShellSession, type ShellSessionDeps } from './session'
import { Settings } from './Settings'
import { Tiles } from './Tiles'
import { GEEN_LICENTIE, appStatus, kopStatus, type ShellLicentie } from './session/index'

export interface AppProps {
  /** De policy bij de start (voor de termijn van de inactiviteitstimer). */
  policy: DevicePolicy
  /**
   * De actuele modus: dezelfde bron als die van `settings` (main.tsx). Waarom niet policy.mode:
   * die is een momentopname van de start, en een ander tabblad kan `shared` opleggen (#19).
   */
  modeSource: MutableModeSource
  settings: SettingsStore
  wipe: () => Promise<WipeResult>
  apps?: readonly AppEntry[]
  /** Alleen voor tests. */
  recent?: Pick<RecentListProps, 'indexedDB' | 'sessionStorage' | 'navigate'>
  confirm?: (message: string) => boolean
  /** Alleen voor tests. */
  session?: ShellSessionDeps
  /** Er staat al een app-database op het toestel (B-48, main.tsx). */
  heeftAppData?: boolean
  /** De gecachete en geverifieerde licentie, alleen gelezen (session/licentie.ts). */
  licentie?: ShellLicentie
  /** Klok; alleen voor tests. */
  now?: () => number
}

/**
 * De shell: eerst het kiesscherm als er nog niets gekozen is (#107, shell.md §3), anders de
 * launcher (#106, shell.md §5): kop, tegels, recente documenten en de instellingen.
 */
export default function App({
  policy,
  modeSource,
  settings,
  wipe,
  apps = APPS,
  recent,
  confirm,
  session,
  heeftAppData: heeftAppDataBijStart = false,
  licentie: licentieBijStart = GEEN_LICENTIE,
  now = Date.now,
}: AppProps) {
  const { mode, ending, warningMsLeft, extend } = useShellSession(policy, modeSource, session)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // De keuze uit de store: die valideert tegen de allowlist en leest in `shared` niets uit
  // localStorage (ADR-0007), zodat het kiesscherm daar na herladen terugkomt (shell.md §3.3).
  const [gebruik, setGebruik] = useState<Gebruik | null>(() => settings.get('gebruik'))
  const [netGekozen, setNetGekozen] = useState(false)
  // Wat main.tsx bij de start las (B-48, licentiecache). Als state, omdat "Alles wissen" beide
  // ongeldig maakt zonder herladen: anders volgt de shell een toestel dat niet meer bestaat.
  const [heeftAppData, setHeeftAppData] = useState(heeftAppDataBijStart)
  const [licentie, setLicentie] = useState<ShellLicentie>(licentieBijStart)
  const [wisMelding, setWisMelding] = useState<string | undefined>(undefined)
  const titel = useRef<HTMLHeadingElement>(null)
  // Na "Alles wissen" een nieuwe mount van de lijst: de stores en de toestand van voor het wissen
  // gaan weg, en de lijst is leeg zonder de database opnieuw aan te maken.
  const [generation, setGeneration] = useState(0)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const shared = mode !== 'personal'

  // Na de keuze verdwijnt de knop met de focus: zet ze op de titel van de launcher (WCAG 2.4.3).
  useEffect(() => {
    if (netGekozen) titel.current?.focus()
  }, [netGekozen])

  const kiesGratis = () => {
    // Geen netwerk (shell.md §3.2, K2): alleen de store, die in `shared` niets blijvend schrijft.
    settings.set('gebruik', 'gratis')
    setGebruik(settings.get('gebruik'))
    setNetGekozen(true)
    setWisMelding(undefined)
  }

  const naWissen = (result: WipeResult) => {
    setGeneration((g) => g + 1)
    // Waarom opnieuw uit de store lezen en niet zomaar null: na een mislukt wissen kan de keuze
    // nog in localStorage staan, en dan hoort de launcher (met de foutmelding) te blijven, zodat
    // de gebruiker opnieuw kan wissen. Na een gelukt wissen is de store leeg en volgt het kiesscherm.
    setGebruik(settings.get('gebruik'))
    setNetGekozen(false)
    if (result.ok) {
      // De databases en de gecachete token zijn weg: niets van voor het wissen mag nog gelden,
      // ook geen licentiestate van een vorige gebruiker op een gedeeld toestel.
      setHeeftAppData(false)
      setLicentie(GEEN_LICENTIE)
      setSettingsOpen(false)
      setWisMelding(t('shell.inst.wissenGelukt'))
    }
  }

  const closeSettings = () => {
    setSettingsOpen(false)
    // De focus terug naar de knop die de dialoog opende (WCAG 2.4.3).
    settingsButton.current?.focus()
  }

  // De pagina wist en herlaadt: niets meer tonen, en de recente lijst (met haar open verbinding met
  // IndexedDB) en de instellingen zijn weg vóór het wissen begint.
  if (ending) {
    return (
      <main className="shell-main">
        <p role="status">{t('shell.sessie.wissen')}</p>
      </main>
    )
  }

  // Tot #21: geen account en geen redirect (shell.md §3.1).
  if (moetKiezen({ gebruik, heeftAccount: false, verwerktRedirect: false, heeftAppData })) {
    return (
      <>
        <Kiesscherm onGratis={kiesGratis} shared={shared} melding={wisMelding} />
        {shared && <IdleWarning msLeft={warningMsLeft} onContinue={extend} />}
      </>
    )
  }

  const kop = kopStatus({ gebruik, snapshot: licentie, now, apps })

  return (
    <>
      <AppHeader name={t('shell.naam')}>
        <AppHeaderFill />
        <Button ref={settingsButton} aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>
          {t('shell.instellingen')}
        </Button>
      </AppHeader>
      <main className="shell-main">
        <h1 ref={titel} tabIndex={-1}>
          {t('shell.titel')}
        </h1>
        {shared && <p className="shell-shared">{t('shell.gedeeld')}</p>}
        {/* De licentiestate één keer, niet per tegel (shell.md §5.2). Vaste teksten: nooit een
            tenant-ID, gebruikers-ID of tier (licentietoken.md §7). */}
        {kop?.state === 'grace' && (
          <p className="shell-licentie">{t('shell.licentie.gratie', { datum: formatDate(new Date(kop.graceUntil * 1000)) })}</p>
        )}
        {kop?.state === 'readonly' && <p className="shell-licentie">{t('shell.licentie.alleenLezen')}</p>}
        <section aria-labelledby="apps-kop">
          <h2 id="apps-kop" className="sr-only">
            {t('shell.tegels.titel')}
          </h2>
          <Tiles
            apps={apps}
            status={(app) => appStatus(app, { gebruik, snapshot: licentie })}
            alleenLezen={kop?.state === 'readonly'}
          />
        </section>
        <RecentList key={generation} mode={modeSource} apps={apps} knownEmpty={generation > 0} {...recent} />
      </main>
      <Settings
        open={settingsOpen}
        onClose={closeSettings}
        mode={mode}
        settings={settings}
        wipe={wipe}
        confirm={confirm}
        onWiped={naWissen}
      />
      {shared && <IdleWarning msLeft={warningMsLeft} onContinue={extend} />}
    </>
  )
}
