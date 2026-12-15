import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createSettingsStore, registreerWorker, wipeOrigin } from '@binnenzak/core'
import '@binnenzak/ui/styles.css'
import './app.css'
import App from './App.tsx'
import { t } from './i18n'
import { createModeSource, readShellPolicy, safe, shellWipeDeps, wipeEverything } from './policy'
import { escaleerBijStart, leesStart } from './start'
import { applyTheme } from './theme'
import { sessieDoorverwijzing } from './doorverwijzing'

/**
 * Oude links met `?sessie=` (#108, B-51, shell.md §1.3): als allereerste stap, vóór het lezen van
 * de modus, het wissen en de weergave. Waarom zo vroeg: bij een doorverwijzing hoort deze pagina
 * niets te lezen of te schrijven; Gezinsplan op /gezinsplan/ doet de rest. De bestemming komt uit
 * sessieDoorverwijzing en is altijd een vast pad op dezelfde origin (geen open redirect).
 */
const doorverwijzing = sessieDoorverwijzing(window.location.pathname, window.location.search)
if (doorverwijzing !== null) window.location.replace(doorverwijzing)
else void start()

function start() {
  const policy = readShellPolicy()
  // Eén bron voor de modus, voor de instellingen, de recente lijst en de weergave (#106, ADR-0007).
  // Waarom niet `() => policy.mode`: een ander tabblad kan tijdens de sessie `shared` opleggen, en
  // vanaf dat moment mag ook het thema niet meer naar localStorage (session.ts).
  const modeSource = createModeSource(policy.mode)

  // Gedeelde instellingen (shell.md §2.2, §6). In `shared` alleen in het geheugen.
  const settings = createSettingsStore({ mode: modeSource.get, storage: () => safe(() => window.localStorage) })
  applyTheme(settings.get('thema') ?? 'systeem')

  /**
   * Modus "gedeeld toestel" (ADR-0007): eerst de restanten van deze origin wissen, zonder ze te
   * lezen, en pas daarna renderen, zoals Gezinsplan. sessionStorage blijft (later de aanmelding,
   * #21); die wordt bij afmelden en inactiviteit gewist.
   */
  async function startWipe() {
    if (modeSource.get() === 'personal') return
    try {
      await wipeOrigin(shellWipeDeps(false))
    } catch {
      // wipeOrigin vangt zelf alles op; de shell bewaart in `shared` toch niets.
    }
  }

  const root = () => createRoot(document.getElementById('root')!)

  return startWipe()
    .then(() =>
      // Alles wat vóór de eerste weergave lokaal gelezen wordt (#107, start.ts), zonder netwerk.
      leesStart({
        policy,
        modeSource,
        settings,
        indexedDB: safe(() => window.indexedDB),
        localStorage: safe(() => window.localStorage),
      }),
    )
    .then((start) => {
      if (start.kind === 'escaleren') {
        // De gecachete token legt `shared` op (ADR-0007, shell.md §4.5): de launcher (en dus de
        // recente lijst en de instellingen) wordt nooit getoond; alleen de melding, zoals bij een
        // escalatie vanuit een ander tabblad (App.tsx). Daarna wissen en herladen.
        root().render(
          <StrictMode>
            <main className="shell-main">
              <p role="status">{t('shell.sessie.wissen')}</p>
            </main>
          </StrictMode>,
        )
        void escaleerBijStart()
        return
      }
      // Service worker (ADR-0017, shell.md §7): pas nu de modus vaststaat, alleen in `personal`
      // (registreerWorker controleert dat zelf) en alleen in een productiebuild. Een escalatie naar
      // `shared` hierboven registreert dus nooit.
      if (import.meta.env.PROD) void registreerWorker({ mode: modeSource.get(), serviceWorker: safe(() => navigator.serviceWorker) })
      root().render(
        <StrictMode>
          <App
            policy={policy}
            modeSource={modeSource}
            settings={settings}
            wipe={() => wipeEverything()}
            heeftAppData={start.appData}
            licentie={start.licentie}
          />
        </StrictMode>,
      )
    })
}
