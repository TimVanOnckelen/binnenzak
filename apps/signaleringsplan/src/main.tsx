import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@binnenzak/ui/styles.css'
import './app.css'
import App from './App.tsx'
import { readBuildPolicy, startWipe } from './deviceMode'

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
void startWipe(policy).then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App policy={policy} />
    </StrictMode>,
  )
})
