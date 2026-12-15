import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createSettingsStore, wipeOrigin } from '@binnenzak/core'
import '@binnenzak/ui/styles.css'
import './app.css'
import App from './App.tsx'
import { readShellPolicy, safe, shellWipeDeps, wipeEverything } from './policy'
import { applyTheme } from './theme'

const policy = readShellPolicy()

// Gedeelde instellingen (shell.md §2.2, §6). In `shared` alleen in het geheugen.
const settings = createSettingsStore({ mode: () => policy.mode, storage: () => safe(() => window.localStorage) })
applyTheme(settings.get('thema') ?? 'systeem')

/**
 * Modus "gedeeld toestel" (ADR-0007): eerst de restanten van deze origin wissen, zonder ze te
 * lezen, en pas daarna renderen, zoals Gezinsplan. sessionStorage blijft (later de aanmelding,
 * #21); die wordt bij afmelden en inactiviteit gewist.
 */
async function startWipe() {
  if (policy.mode === 'personal') return
  try {
    await wipeOrigin(shellWipeDeps(false))
  } catch {
    // wipeOrigin vangt zelf alles op; de shell bewaart in `shared` toch niets.
  }
}

void startWipe().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App policy={policy} settings={settings} wipe={() => wipeEverything()} />
    </StrictMode>,
  )
})
