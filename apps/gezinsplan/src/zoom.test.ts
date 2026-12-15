import { describe, expect, it } from 'vitest'
import { ZOOM_MAX, ZOOM_MIN, clampZoom, focusFraction, pinchZoom, scrollForFocus, touchDistance } from './zoom'

describe('zoom van de mindmap', () => {
  it('houdt de zoom tussen min en max', () => {
    expect(clampZoom(0.2)).toBe(ZOOM_MIN)
    expect(clampZoom(9)).toBe(ZOOM_MAX)
    expect(clampZoom(2)).toBe(2)
    expect(clampZoom(NaN)).toBe(1)
  })
  it('meet de afstand tussen twee vingers', () => {
    expect(touchDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5)
  })
  it('zoomt in als de vingers uit elkaar gaan en uit als ze naar elkaar gaan', () => {
    expect(pinchZoom(1, 100, 200)).toBe(2)
    expect(pinchZoom(2, 100, 50)).toBe(1)
    expect(pinchZoom(3, 100, 900)).toBe(ZOOM_MAX)
    expect(pinchZoom(2, 0, 50)).toBe(2)
  })
  it('houdt het punt onder de vingers op zijn plaats', () => {
    expect(scrollForFocus(0.5, 2000, 150)).toBe(850)
    expect(scrollForFocus(0, 2000, 150)).toBe(0)
  })
  it('bepaalt de focus ten opzichte van de inhoud en klemt een punt in de marge vast', () => {
    expect(focusFraction(300, 100, 400)).toBe(0.5)
    // Mindmap kleiner dan het venster: een punt links of rechts van de inhoud hoort bij de rand.
    expect(focusFraction(20, 100, 400)).toBe(0)
    expect(focusFraction(900, 100, 400)).toBe(1)
    expect(focusFraction(5, 0, 0)).toBe(0.5)
  })
})
