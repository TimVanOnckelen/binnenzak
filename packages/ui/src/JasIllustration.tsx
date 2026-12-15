/**
 * Illustratie "opengeslagen jas" (richting B, B-31): een jas in `merk` met de voering in `voering`
 * en een briefje in de zak. Lokale inline svg, geen extern bestand en geen netwerkverkeer
 * (ADR-0001). Puur decoratief: verborgen voor schermlezers en niet focusseerbaar (WCAG 1.1.1).
 */
export function JasIllustration({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 240 200"
      width="240"
      height="200"
      aria-hidden="true"
      focusable="false"
      tabIndex={-1}
      role="presentation"
    >
      <path d="M40 40 L100 20 L120 60 L140 20 L200 40 L224 180 L16 180 Z" fill="var(--merk)" />
      <path d="M100 20 L120 60 L140 20 L152 180 L88 180 Z" fill="var(--voering)" />
      <rect x="150" y="120" width="44" height="40" rx="4" fill="var(--jas-ink)" />
      <rect x="158" y="104" width="26" height="30" rx="2" fill="#ffffff" transform="rotate(-6 171 119)" />
    </svg>
  )
}
