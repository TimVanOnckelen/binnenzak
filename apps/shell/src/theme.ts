import type { Thema } from '@binnenzak/core'

/**
 * Zet het thema via data-theme op <html>, zoals de tokens het verwachten (packages/ui/src/tokens.css).
 * `systeem`: geen attribuut, dan volgt de pagina prefers-color-scheme.
 */
export function applyTheme(thema: Thema, root: HTMLElement = document.documentElement) {
  if (thema === 'licht') root.setAttribute('data-theme', 'light')
  else if (thema === 'donker') root.setAttribute('data-theme', 'dark')
  else root.removeAttribute('data-theme')
}
