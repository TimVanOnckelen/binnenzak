/* De SVG-vormen per toon (spec §7.1), apart van het onderdeel zodat dat alleen een component exporteert. */
import type { ReactElement } from 'react'
import type { Toon } from '../format/types'

/** Punten van een regelmatige veelhoek in een kader van 20 bij 20. */
const veelhoek = (hoeken: number, start: number): string =>
  Array.from({ length: hoeken }, (_, i) => {
    const a = start + (i * 2 * Math.PI) / hoeken
    return `${(10 + 9 * Math.cos(a)).toFixed(2)},${(10 + 9 * Math.sin(a)).toFixed(2)}`
  }).join(' ')

export const TOON_VORM: Record<Toon, ReactElement> = {
  groen: <circle cx="10" cy="10" r="9" />,
  oranje: <polygon points="10,1 19,18 1,18" />,
  rood: <polygon points={veelhoek(8, Math.PI / 8)} />,
  blauw: <rect x="1.5" y="1.5" width="17" height="17" />,
  paars: <polygon points="10,1 19,10 10,19 1,10" />,
  grijs: <polygon points={veelhoek(6, 0)} />,
}
