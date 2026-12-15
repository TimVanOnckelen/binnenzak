/*
 * Rekenkunde van het verplaatsen van een kaart (#131, spec mindmap-bewerken.md §6.2, §7.1, §8.1).
 * Puur: geen DOM, geen React, zodat ze zonder browser getest wordt. Niets hier logt.
 */
import { normalizePosition, type Position } from './positions'

/** Een sleepbeweging start pas na 4 CSS-pixels; daaronder is het een klik (spec §8.1). */
export const DRAG_THRESHOLD = 4

/** Stap van een pijltjestoets en een verplaatsknop, en met Shift (spec §7.1). */
export const STEP = 10
export const STEP_LARGE = 50

export interface Point {
  x: number
  y: number
}

/** Is de aanwijzer ver genoeg van het begin om een sleepbeweging te zijn? */
export const passedThreshold = (start: Point, now: Point): boolean =>
  Math.hypot(now.x - start.x, now.y - start.y) >= DRAG_THRESHOLD

/**
 * Nieuwe positie tijdens het slepen. `scale` is de totale schaal van het blad op het scherm
 * (passend maken keer zoom), zodat het punt onder de aanwijzer bij elke zoom hetzelfde punt van de
 * kaart blijft: een verplaatsing van `d` schermpixels is `d / scale` werkvlak-eenheden. De uitkomst
 * is genormaliseerd (afgerond en geklemd op de grenzen van het bestand).
 */
export function dragPosition(start: Position, startPointer: Point, pointer: Point, scale: number): Position {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  const p = normalizePosition(start.x + (pointer.x - startPointer.x) / s, start.y + (pointer.y - startPointer.y) / s)
  return p ?? start
}

/** Verplaatsing van een pijltjestoets, of undefined als het geen pijl is. */
export function arrowDelta(key: string, shift: boolean): Point | undefined {
  const n = shift ? STEP_LARGE : STEP
  switch (key) {
    case 'ArrowLeft':
      return { x: -n, y: 0 }
    case 'ArrowRight':
      return { x: n, y: 0 }
    case 'ArrowUp':
      return { x: 0, y: -n }
    case 'ArrowDown':
      return { x: 0, y: n }
    default:
      return undefined
  }
}

/** Positie na een stap, genormaliseerd (dus geklemd op de grenzen). */
export function stepPosition(from: Position, delta: Point): Position {
  return normalizePosition(from.x + delta.x, from.y + delta.y) ?? from
}
