import { useEffect, useState } from 'react'

export type Theme = 'system' | 'light' | 'dark'

const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' }

/**
 * Themakeuze (licht, donker, volgt het toestel) via data-theme op <html>, zoals de tokens het verwachten.
 * De keuze blijft bewust in het geheugen: ze wordt nergens opgeslagen, dus ook niet in localStorage.
 */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>('system')
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', theme)
  }, [theme])
  return [theme, () => setTheme((t) => NEXT[t])]
}
