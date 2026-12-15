import { describe, expect, it } from 'vitest'
import { DRAG_THRESHOLD, STEP, STEP_LARGE, arrowDelta, dragPosition, passedThreshold, stepPosition } from './mindmapDrag'
import { POSITION_MAX, POSITION_MIN } from './positions'

describe('dragPosition: de omrekening van schermpixels naar werkvlak-eenheden', () => {
  const start = { x: 100, y: -50 }
  const down = { x: 400, y: 300 }

  it.each([
    ['zoom 50 %', 0.5, { x: 100 + 80, y: -50 + 40 }],
    ['zoom 100 %', 1, { x: 100 + 40, y: -50 + 20 }],
    ['maximale zoom (4x)', 4, { x: 100 + 10, y: -50 + 5 }],
  ])('bij %s volgt de kaart de aanwijzer: 40 x 20 px schermverplaatsing', (_n, scale, expected) => {
    expect(dragPosition(start, down, { x: 440, y: 320 }, scale)).toEqual(expected)
  })

  it('houdt het punt onder de aanwijzer vast: schermverplaatsing is eenheden keer schaal, bij elke schaal', () => {
    for (const scale of [0.5, 1, 1.7, 4]) {
      const p = dragPosition(start, down, { x: 520, y: 180 }, scale)
      expect(Math.abs((p.x - start.x) * scale - 120)).toBeLessThanOrEqual(scale / 2 + 1e-9) // afronding op hele eenheden
      expect(Math.abs((p.y - start.y) * scale + 120)).toBeLessThanOrEqual(scale / 2 + 1e-9)
    }
  })

  it('rondt af op gehele getallen en klemt op de grenzen van het bestand', () => {
    expect(dragPosition({ x: 0, y: 0 }, down, { x: 403, y: 300 }, 2)).toEqual({ x: 2, y: 0 }) // 1,5 -> 2
    expect(dragPosition({ x: 4990, y: -4990 }, down, { x: 9000, y: -9000 }, 1)).toEqual({ x: POSITION_MAX, y: POSITION_MIN })
  })

  it('gebruikt bij een onbruikbare schaal de schaal 1 en geeft nooit NaN', () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      const p = dragPosition(start, down, { x: 410, y: 300 }, bad)
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true)
    }
    expect(dragPosition(start, down, { x: 410, y: 300 }, 0)).toEqual({ x: 110, y: -50 })
  })
})

describe('sleepdrempel', () => {
  it('start pas vanaf 4 CSS-pixels', () => {
    expect(DRAG_THRESHOLD).toBe(4)
    expect(passedThreshold({ x: 0, y: 0 }, { x: 3, y: 0 })).toBe(false)
    expect(passedThreshold({ x: 0, y: 0 }, { x: 2, y: 2 })).toBe(false)
    expect(passedThreshold({ x: 0, y: 0 }, { x: 0, y: 4 })).toBe(true)
  })
})

describe('toetsenbord en verplaatsknoppen', () => {
  it('pijl verplaatst 10, met Shift 50; andere toetsen niets', () => {
    expect(arrowDelta('ArrowLeft', false)).toEqual({ x: -STEP, y: 0 })
    expect(arrowDelta('ArrowDown', false)).toEqual({ x: 0, y: STEP })
    expect(arrowDelta('ArrowUp', true)).toEqual({ x: 0, y: -STEP_LARGE })
    expect(arrowDelta('ArrowRight', true)).toEqual({ x: STEP_LARGE, y: 0 })
    expect(arrowDelta('a', false)).toBeUndefined()
  })

  it('bereikt elke grens, ook vanaf een positie die geen veelvoud van 10 is', () => {
    let p = { x: 4993, y: 0 }
    for (let i = 0; i < 3; i++) p = stepPosition(p, { x: STEP, y: 0 })
    expect(p.x).toBe(POSITION_MAX)
    let q = { x: 0, y: -4995 }
    q = stepPosition(q, { x: 0, y: -STEP_LARGE })
    expect(q.y).toBe(POSITION_MIN)
  })

  it('een stap tegen de grens verandert niets', () => {
    const edge = { x: POSITION_MAX, y: 0 }
    expect(stepPosition(edge, { x: STEP, y: 0 })).toEqual(edge)
  })
})
