// Zoomen van de mindmap met twee vingers of met de knoppen (B-06, #16). Zuivere hulpfuncties,
// zodat de rekenkunde zonder browser getest kan worden. 1 = de mindmap past in het venster.

export const ZOOM_MIN = 1
export const ZOOM_MAX = 4
export const ZOOM_STEP = 1.25

export const clampZoom = (z: number): number => (Number.isFinite(z) ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) : 1)

/** Afstand tussen twee aanrakingspunten. */
export const touchDistance = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y)

/** Nieuwe zoom na een pinch: de beginzoom keer de verhouding van de afstanden. */
export const pinchZoom = (startZoom: number, startDistance: number, distance: number): number =>
  startDistance > 0 ? clampZoom(startZoom * (distance / startDistance)) : startZoom

/**
 * Scrollpositie die het punt onder de vingers op dezelfde plek in het venster houdt.
 * `frac` = positie in de inhoud (0..1), `offset` = positie van het punt in het venster in px.
 */
export const scrollForFocus = (frac: number, contentSize: number, offset: number): number => Math.max(0, frac * contentSize - offset)

/**
 * Positie (0..1) van een punt in de inhoud, voor de focus van een zoom. `pos` en `start` staan in
 * hetzelfde coördinatenstelsel (bv. clientX en de linkerrand van de inhoud). Is de inhoud kleiner
 * dan het venster, dan ligt ze gecentreerd met marge: een punt in die marge hoort bij de rand van
 * de inhoud, niet bij een positie erbuiten (die tot een sprong na het zoomen leidt).
 */
export const focusFraction = (pos: number, start: number, size: number): number =>
  size > 0 ? Math.min(1, Math.max(0, (pos - start) / size)) : 0.5
