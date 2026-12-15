// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { keepActiveLineInView, scrollDeltaFor, visibleBand } from './keepInView'

describe('scrollDeltaFor', () => {
  const zichtbaar = { top: 0, bottom: 400 } // iPad met schermtoetsenbord: maar 400 px over
  it('doet niets als de regel in beeld is', () => {
    expect(scrollDeltaFor({ top: 100, bottom: 120 }, zichtbaar)).toBe(0)
  })
  it('scrolt omlaag als het toetsenbord de regel bedekt', () => {
    expect(scrollDeltaFor({ top: 380, bottom: 404 }, zichtbaar, 12)).toBe(16)
  })
  it('scrolt omhoog als de regel boven het zichtbare deel valt', () => {
    expect(scrollDeltaFor({ top: -30, bottom: -10 }, zichtbaar, 12)).toBe(-42)
  })
  it('houdt rekening met de verschuiving van de visuele viewport', () => {
    expect(scrollDeltaFor({ top: 100, bottom: 120 }, { top: 300, bottom: 700 })).toBeLessThan(0)
  })
})

describe('keepActiveLineInView', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })
  const veld = (top: number, height = 24) => {
    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
    input.getBoundingClientRect = () => ({ top, bottom: top + height, left: 0, right: 100, width: 100, height, x: 0, y: top, toJSON() {} })
    window.scrollBy = vi.fn() as unknown as typeof window.scrollBy
    return input
  }

  it('scrolt het veld in beeld als het onder het schermtoetsenbord valt', () => {
    vi.stubGlobal('visualViewport', { offsetTop: 0, height: 380 })
    veld(500)
    expect(keepActiveLineInView()).toBe(true)
    expect(window.scrollBy).toHaveBeenCalledWith(0, expect.any(Number))
    expect((window.scrollBy as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBeGreaterThan(0)
  })

  it('scrolt eerst de scrollende voorouder en het venster voor de rest', () => {
    vi.stubGlobal('visualViewport', { offsetTop: 0, height: 380 })
    const wrap = document.createElement('div')
    wrap.style.overflowY = 'auto'
    Object.defineProperty(wrap, 'scrollHeight', { value: 1000 })
    Object.defineProperty(wrap, 'clientHeight', { value: 300 })
    document.body.append(wrap)
    const input = document.createElement('input')
    wrap.append(input)
    input.focus()
    input.getBoundingClientRect = () => ({ top: 500, bottom: 524, left: 0, right: 100, width: 100, height: 24, x: 0, y: 500, toJSON() {} })
    window.scrollBy = vi.fn() as unknown as typeof window.scrollBy
    expect(keepActiveLineInView()).toBe(true)
    expect(wrap.scrollTop).toBeGreaterThan(0)
    expect(window.scrollBy).not.toHaveBeenCalled()
  })

  it('scrolt een paneel dat kleiner is dan het scherm als de regel onder zijn rand valt, ook al is ze in beeld op het scherm', () => {
    vi.stubGlobal('visualViewport', { offsetTop: 0, height: 800 }) // geen schermtoetsenbord: de regel is voor het scherm zichtbaar
    const paneel = document.createElement('div')
    paneel.style.overflowY = 'auto'
    Object.defineProperty(paneel, 'scrollHeight', { value: 1000 })
    Object.defineProperty(paneel, 'clientHeight', { value: 300 })
    paneel.getBoundingClientRect = () => ({ top: 100, bottom: 400, left: 0, right: 500, width: 500, height: 300, x: 0, y: 100, toJSON() {} })
    document.body.append(paneel)
    const input = document.createElement('input')
    paneel.append(input)
    input.focus()
    input.getBoundingClientRect = () => ({ top: 450, bottom: 474, left: 0, right: 100, width: 100, height: 24, x: 0, y: 450, toJSON() {} })
    window.scrollBy = vi.fn() as unknown as typeof window.scrollBy
    expect(keepActiveLineInView()).toBe(true)
    // 474 - (400 - 12) = 86 omlaag in het paneel; het venster blijft staan.
    expect(paneel.scrollTop).toBe(86)
    expect(window.scrollBy).not.toHaveBeenCalled()
  })

  it('laat een paneel staan als de regel binnen zijn rand valt', () => {
    vi.stubGlobal('visualViewport', { offsetTop: 0, height: 800 })
    const paneel = document.createElement('div')
    paneel.style.overflowY = 'auto'
    Object.defineProperty(paneel, 'scrollHeight', { value: 1000 })
    Object.defineProperty(paneel, 'clientHeight', { value: 300 })
    paneel.getBoundingClientRect = () => ({ top: 100, bottom: 400, left: 0, right: 500, width: 500, height: 300, x: 0, y: 100, toJSON() {} })
    document.body.append(paneel)
    const input = document.createElement('input')
    paneel.append(input)
    input.focus()
    input.getBoundingClientRect = () => ({ top: 200, bottom: 224, left: 0, right: 100, width: 100, height: 24, x: 0, y: 200, toJSON() {} })
    window.scrollBy = vi.fn() as unknown as typeof window.scrollBy
    expect(keepActiveLineInView()).toBe(false)
    expect(paneel.scrollTop).toBe(0)
  })

  it('doet niets voor een veld dat al zichtbaar is', () => {
    vi.stubGlobal('visualViewport', { offsetTop: 0, height: 380 })
    veld(100)
    expect(keepActiveLineInView()).toBe(false)
    expect(window.scrollBy).not.toHaveBeenCalled()
  })

  it('valt terug op de hoogte van het venster zonder visualViewport', () => {
    vi.stubGlobal('visualViewport', null)
    expect(visibleBand(window)).toEqual({ top: 0, bottom: window.innerHeight })
  })
})
