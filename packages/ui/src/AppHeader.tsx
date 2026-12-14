import type { ReactNode } from 'react'

/**
 * Werkbalk bovenaan een app: naam links, daarna navigatie, dan een vulling en de acties rechts.
 * Het element is een <header> (banner-landmark); de kinderen bepalen zelf hun volgorde.
 */
export function AppHeader({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <header className="topbar">
      <span className="wordmark">{name}</span>
      {children}
    </header>
  )
}

/** Vult de ruimte tussen navigatie en acties. */
export function AppHeaderFill() {
  return <div className="topbar-fill" />
}
