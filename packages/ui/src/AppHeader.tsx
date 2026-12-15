import type { ReactNode } from 'react'

// Merknaam en scheidingsteken zijn eigennaam en leesteken, geen vertaalbare tekst (B-07).
const MERK = 'binnenzak'
const SCHEIDER = ' | '

/** Het merkteken: een binnenzak met koraal voering. Decoratief; de naam staat ernaast in tekst. */
export function BinnenzakLogo({ size = 24 }: { size?: number }) {
  return (
    <svg className="logo" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="var(--merk)" />
      <path d="M14 22h36v24a6 6 0 0 1-6 6H20a6 6 0 0 1-6-6z" fill="var(--voering)" />
      <path d="M14 22h36v8H14z" fill="#fff" />
    </svg>
  )
}

/**
 * Werkbalk bovenaan een app: logo en "binnenzak | naam" links, daarna navigatie, dan een vulling
 * en de acties rechts. Het element is een <header> (banner-landmark); de kinderen bepalen zelf
 * hun volgorde. Is de naam zelf het merk, dan staat het merk er één keer.
 */
export function AppHeader({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <header className="topbar">
      <span className="wordmark">
        <BinnenzakLogo />
        <span className="wordmark-text">
          {/* eslint-disable-next-line binnenzak/geen-harde-teksten -- merknaam en scheidingsteken, niet te vertalen */}
          {name === MERK ? (
            MERK
          ) : (
            <>
              {/* eslint-disable-next-line binnenzak/geen-harde-teksten -- merknaam en scheidingsteken */}
              <span className="wordmark-merk">{MERK}</span>
              <span className="wordmark-sep">{SCHEIDER}</span>
              {name}
            </>
          )}
        </span>
      </span>
      {children}
    </header>
  )
}

/** Vult de ruimte tussen navigatie en acties. */
export function AppHeaderFill() {
  return <div className="topbar-fill" />
}
