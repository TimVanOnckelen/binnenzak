import { useRef, useState } from 'react'
import type { DevicePolicy, SettingsStore, WipeResult } from '@binnenzak/core'
import { AppHeader, AppHeaderFill, Button } from '@binnenzak/ui'
import { APPS, type AppEntry } from './apps'
import { t } from './i18n'
import { RecentList, type RecentListProps } from './RecentList'
import { Settings } from './Settings'
import { Tiles } from './Tiles'

export interface AppProps {
  policy: DevicePolicy
  settings: SettingsStore
  wipe: () => Promise<WipeResult>
  apps?: readonly AppEntry[]
  /** Alleen voor tests. */
  recent?: Pick<RecentListProps, 'indexedDB' | 'sessionStorage' | 'navigate'>
  confirm?: (message: string) => boolean
}

/** De launcher (#106, shell.md §5): kop, tegels, recente documenten en de instellingen. */
export default function App({ policy, settings, wipe, apps = APPS, recent, confirm }: AppProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Na "Alles wissen" een nieuwe mount van de lijst: de stores en de toestand van voor het wissen
  // gaan weg, en de lijst is leeg zonder de database opnieuw aan te maken.
  const [generation, setGeneration] = useState(0)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const shared = policy.mode !== 'personal'

  const closeSettings = () => {
    setSettingsOpen(false)
    // De focus terug naar de knop die de dialoog opende (WCAG 2.4.3).
    settingsButton.current?.focus()
  }

  return (
    <>
      <AppHeader name={t('shell.naam')}>
        <AppHeaderFill />
        <Button ref={settingsButton} aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>
          {t('shell.instellingen')}
        </Button>
      </AppHeader>
      <main className="shell-main">
        <h1>{t('shell.titel')}</h1>
        {shared && <p className="shell-shared">{t('shell.gedeeld')}</p>}
        <section aria-labelledby="apps-kop">
          <h2 id="apps-kop" className="sr-only">
            {t('shell.tegels.titel')}
          </h2>
          <Tiles apps={apps} />
        </section>
        <RecentList key={generation} mode={policy.mode} apps={apps} knownEmpty={generation > 0} {...recent} />
      </main>
      <Settings
        open={settingsOpen}
        onClose={closeSettings}
        mode={policy.mode}
        settings={settings}
        wipe={wipe}
        confirm={confirm}
        onWiped={() => setGeneration((g) => g + 1)}
      />
    </>
  )
}
