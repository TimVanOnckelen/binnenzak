/**
 * Illustratie "opengeslagen jas" (richting B, B-31): een opengeslagen jas in `merk`, de voering in
 * `voering`, een briefje (`briefje`) en een zak met een stippellijn. Vult haar houder
 * (`preserveAspectRatio` slice), zodat de houder bepaalt hoeveel ervan zichtbaar is. Lokale inline
 * svg, geen extern bestand en geen netwerkverkeer (ADR-0001). Puur decoratief: verborgen voor
 * schermlezers en niet focusseerbaar (WCAG 1.1.1).
 */
export function JasIllustration({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 520 560" preserveAspectRatio="xMidYMin slice" aria-hidden="true" focusable="false">
      <path d="M190 0H520V560H60L110 420V140Z" fill="var(--voering)" />
      <path d="M190 0H110L60 140V560H0V0Z" fill="var(--merk)" />
      <g transform="rotate(-8 360 230)">
        <rect x="285" y="130" width="160" height="196" rx="8" fill="var(--briefje)" />
        <rect x="312" y="170" width="100" height="9" rx="4.5" fill="#e4e7ec" />
        <rect x="312" y="194" width="80" height="9" rx="4.5" fill="#e4e7ec" />
        <rect x="312" y="218" width="92" height="9" rx="4.5" fill="#e4e7ec" />
      </g>
      <path d="M230 270H500V340A90 90 0 0 1 410 430H320A90 90 0 0 1 230 340Z" fill="var(--merk)" />
      <line x1="256" y1="302" x2="474" y2="302" stroke="var(--voering)" strokeWidth="4" strokeDasharray="12 9" strokeLinecap="round" />
    </svg>
  )
}
