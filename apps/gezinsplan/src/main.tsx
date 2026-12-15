import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registreerWorker, wipeOrigin, type WipeResult } from '@binnenzak/core'
import '@binnenzak/ui/styles.css'
import './index.css'
import App from './App.tsx'
import { DeviceSessionContext, browserWipeDeps, readBuildPolicy, sessionEndReason, type DeviceSession } from './deviceMode'
import { consumeHandoff } from './startHandoff'

const policy = readBuildPolicy()
// Eén keer lezen en meteen verwijderen, vóór iets anders (shell.md §2.3). PlanApp leest dezelfde
// waarde later uit het geheugen.
consumeHandoff(policy.mode)

/**
 * Modus "gedeeld toestel" (#13, ADR-0007): eerst alle restanten van deze origin wissen, zonder ze
 * te lezen, en pas daarna renderen. Waarom vóór de render: zo kan geen enkel onderdeel van de app
 * een oud plan, een oude instelling of een oude cache inlezen en tonen. sessionStorage blijft
 * (later de MSAL-cache, #21); die wordt bij afmelden en inactiviteit gewist.
 */
async function startWipe(): Promise<WipeResult | null> {
  if (policy.mode !== 'shared') return null
  try {
    return await wipeOrigin(browserWipeDeps(false))
  } catch {
    // wipeOrigin vangt zelf alles op; dit is een vangnet. De app start dan toch, in het geheugen.
    return { ok: false, failed: ['indexeddb'] }
  }
}

/**
 * #12 (versleuteling.md §7 punt 9): vraag de browser de opslag niet zelf op te ruimen. In Safari
 * kan opslag van een site zonder interactie na 7 dagen gewist worden, en dan verdwijnen sleutel en
 * plan samen. Best effort: weigert de browser, dan werkt de app gewoon verder. Niet in de modus
 * `shared`: daar mag er net niets blijven.
 */
function requestPersistentStorage() {
  if (policy.mode === 'shared') return
  try {
    void navigator.storage?.persist?.().catch(() => {})
  } catch {
    // Geen StorageManager: niets aan te doen.
  }
}

requestPersistentStorage()

/** `navigator.serviceWorker` kan ontbreken (onveilige context) of gooien. */
function safeServiceWorker() {
  try {
    return navigator.serviceWorker ?? undefined
  } catch {
    return undefined
  }
}

void startWipe().then((wipe) => {
  // Service worker (ADR-0017, shell.md §7): pas na het wissen bij de start, alleen in `personal`
  // (registreerWorker controleert dat zelf) en alleen in een productiebuild. Dezelfde worker als de
  // launcher (/sw.js, scope /). In de losse e2e-build van Gezinsplan bestaat /sw.js niet; de
  // registratie faalt dan stil, en de app werkt zoals zonder worker.
  if (import.meta.env.PROD) void registreerWorker({ mode: policy.mode, serviceWorker: safeServiceWorker() })
  const endReason = policy.mode === 'shared' ? sessionEndReason(window.location.search) : null
  const session: DeviceSession = {
    policy,
    startWipe: wipe,
    sessionEnded: endReason !== null,
    endReason,
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <DeviceSessionContext.Provider value={session}>
        <App />
      </DeviceSessionContext.Provider>
    </StrictMode>,
  )
})
