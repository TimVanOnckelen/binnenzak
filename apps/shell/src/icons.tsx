import type { SVGAttributes } from 'react'

/*
 * Eigen pictogrammen voor de tegels (#106). Waarom geen icoonbibliotheek: de shell heeft er maar
 * enkele nodig, en elke dependency is code die in de bundle komt en bewaakt moet worden (B-13).
 * Decoratief: AppIcon zet aria-hidden; de naam van de app staat als tekst naast het pictogram.
 * `currentColor`, zodat de kleur uit de tokens komt (--on-voering, contrast in tokens.test.ts).
 */
const BASE = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

/** Twee personen: een gezin. */
export function GezinsplanIcon(props: SVGAttributes<SVGElement>) {
  return (
    <svg {...BASE} {...props}>
      <circle cx="9" cy="7" r="3" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <path d="M15.5 14.2c.5-.1 1-.2 1.5-.2 2.8 0 5 2.2 5 5" />
    </svg>
  )
}

/** Een centrum met verbonden punten: een netwerk rond een persoon. */
export function NetwerkkaartIcon(props: SVGAttributes<SVGElement>) {
  return (
    <svg {...BASE} {...props}>
      <circle cx="12" cy="12" r="3" />
      <circle cx="4.5" cy="5" r="2" />
      <circle cx="19.5" cy="5" r="2" />
      <circle cx="12" cy="21" r="1.8" />
      <path d="M6 6.5l3.8 3.6M18 6.5l-3.8 3.6M12 15v4.2" />
    </svg>
  )
}

/**
 * Een niveaumeter met drie balken van laag naar hoog: de fasen van een signaleringsplan (#186).
 * Waarom vormen en geen kleuren: de app gebruikt groen, oranje en rood voor de fasen, en een
 * pictogram in die kleuren zou op de launcher een fase lijken aan te geven. De kleur komt alleen
 * uit `currentColor` (--on-voering), zoals bij de andere pictogrammen.
 */
export function SignaleringsplanIcon(props: SVGAttributes<SVGElement>) {
  return (
    <svg {...BASE} {...props}>
      <path d="M3 21h18" />
      <rect x="4" y="14" width="4" height="4" rx="1" />
      <rect x="10" y="10" width="4" height="8" rx="1" />
      <rect x="16" y="5" width="4" height="13" rx="1" />
    </svg>
  )
}
