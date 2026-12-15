import { useEffect, useState } from 'react'
import { createSettingsStore, type DeviceMode, type SettingsStore, type Thema } from '@binnenzak/core'

export type Theme = 'system' | 'light' | 'dark'

export const NEXT_THEME: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' }

const TO_SETTING: Record<Theme, Thema> = { system: 'systeem', light: 'licht', dark: 'donker' }
const FROM_SETTING: Record<Thema, Theme> = { systeem: 'system', licht: 'light', donker: 'dark' }

const localStore = () => {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/**
 * Themakeuze (licht, donker, volgt het toestel) via data-theme op <html>, zoals de tokens het verwachten.
 * Sinds #106 gedeeld met de launcher via `binnenzak_thema` (shell.md §6): in `personal` bewaard in
 * localStorage (een vaste waarde, geen inhoud), in `shared` alleen in het geheugen (ADR-0007, B-01).
 * De modus wordt bij de start vastgelegd; een wissel naar `shared` herlaadt de pagina.
 */
export function useTheme(mode: DeviceMode, storage: () => Storage | undefined = localStore): [Theme, () => void] {
  const [settings] = useState<SettingsStore>(() => createSettingsStore({ mode: () => mode, storage }))
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = settings.get('thema')
    return saved ? FROM_SETTING[saved] : 'system'
  })
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', theme)
  }, [theme])
  // Bewaren buiten de updater van setState: die moet puur blijven (StrictMode roept hem twee keer aan).
  const cycle = () => {
    const next = NEXT_THEME[theme]
    settings.set('thema', TO_SETTING[next])
    setTheme(next)
  }
  return [theme, cycle]
}
