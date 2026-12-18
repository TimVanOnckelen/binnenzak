import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@binnenzak/ui/styles.css'
import './app.css'
import App from './App.tsx'
import { readBuildPolicy, readSessionEnd, startWipe } from './deviceMode'

const policy = readBuildPolicy()

/**
 * #12 (versleuteling.md §7 punt 9), zoals Gezinsplan: vraag de browser de opslag niet zelf op te
 * ruimen, anders kan Safari sleutel en plan na 7 dagen samen wissen. Best effort. Niet in de modus
 * `shared`: daar mag er net niets blijven.
 */
function requestPersistentStorage() {
  if (policy.mode !== 'personal') return
  try {
    void navigator.storage?.persist?.().catch(() => {})
  } catch {
    // Geen StorageManager: niets aan te doen.
  }
}

requestPersistentStorage()

// In `shared` eerst alle restanten van de origin wissen en pas daarna renderen (ADR-0007): zo kan
// geen enkel onderdeel een oud plan of een oude sleutel inlezen.
// #188: waarom de vorige pagina eindigde (`?sessie=`, alleen in `shared`). Eén keer lezen en de
// parameter meteen uit de adresbalk halen: zo toont herladen of een bladwijzer de melding niet
// opnieuw, en staat er niets over de sessie in de geschiedenis. De parameter kiest alleen een vaste
// melding; de modus komt uit de build en de vlag, nooit uit de URL (B-01).
const endReason = readSessionEnd(policy, window.location.search)
if (endReason) window.history.replaceState(null, '', './')

void startWipe(policy).then((wipe) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App policy={policy} start={{ endReason, wipeIncomplete: wipe?.ok === false }} />
    </StrictMode>,
  )
})
