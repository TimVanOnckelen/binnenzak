import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createSettingsStore, wipeOrigin } from '@binnenzak/core'
import '@binnenzak/ui/styles.css'
import './app.css'
import App from './App.tsx'
import { heeftAppData, neemGratisAanBijAppData } from './kiezen'
import { createModeSource, readShellPolicy, safe, shellWipeDeps, wipeEverything } from './policy'
import { GEEN_LICENTIE, leesLicentie, type ShellLicentie } from './session/index'
import { applyTheme } from './theme'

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

/**
 * Alles wat vóór de eerste weergave lokaal gelezen wordt (#107), zonder netwerk:
 * - B-48: staan er al plannen, dan geldt "gratis" zonder kiesscherm. Pas na het wissen in `shared`,
 *   zodat een restant van een vorige sessie het kiesscherm daar niet overslaat.
 * - De gecachete licentietoken, alleen gelezen en geverifieerd met de meegebouwde sleutels.
 *   In `shared` geen opslag: daar staat de token alleen in het geheugen van de app.
 */
async function leesStart(): Promise<{ appData: boolean; licentie: ShellLicentie }> {
  const appData = await heeftAppData(safe(() => window.indexedDB))
  neemGratisAanBijAppData(settings, appData)
  let licentie = GEEN_LICENTIE
  try {
    licentie = await leesLicentie({
      gebruik: settings.get('gebruik'),
      storage: modeSource.get() === 'personal' ? (safe(() => window.localStorage) ?? null) : null,
    })
  } catch {
    // leesLicentie vangt zelf alles op; zonder licentie gelden de regels voor "geen geldige token".
  }
  return { appData, licentie }
}

void startWipe()
  .then(leesStart)
  .then(({ appData, licentie }) => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App
          policy={policy}
          modeSource={modeSource}
          settings={settings}
          wipe={() => wipeEverything()}
          heeftAppData={appData}
          licentie={licentie}
        />
      </StrictMode>,
    )
  })
