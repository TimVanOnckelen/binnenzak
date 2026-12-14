import { describe, expect, it } from 'vitest'
import { PLAN_MAX_BYTES, PLAN_WARN_BYTES, fitsInPlan, jsonBytes, planBytes, planSizeLevel } from './planSize'

describe('planSize (ADR-0003 punt 6: waarschuwing vanaf 5 MB, hard 10 MB)', () => {
  it('gebruikt decimale megabytes', () => {
    expect(PLAN_WARN_BYTES).toBe(5_000_000)
    expect(PLAN_MAX_BYTES).toBe(10_000_000)
  })

  it.each([
    [0, 'ok'],
    [4_999_999, 'ok'],
    [5_000_000, 'warn'],
    [10_000_000, 'warn'],
    [10_000_001, 'over'],
  ] as const)('%i bytes -> %s', (bytes, level) => {
    expect(planSizeLevel(bytes)).toBe(level)
  })

  it('laat toevoegen toe tot en met precies 10 MB', () => {
    expect(fitsInPlan(9_999_999, 1)).toBe(true)
    expect(fitsInPlan(10_000_000, 0)).toBe(true)
    expect(fitsInPlan(10_000_000, 1)).toBe(false)
    expect(fitsInPlan(4_000_000, 6_000_001)).toBe(false)
  })

  it.each(['', 'abc', 'Zoë', 'Één € 🙂', 'ࠀ߿\u007f', 'los \ud800 surrogaat', 'eind \udc00'])(
    'telt UTF-8-bytes, niet tekens: %s',
    (text) => {
      expect(planBytes(text)).toBe(new TextEncoder().encode(text).length)
    },
  )

  it('multibyte-tekens tellen als meerdere bytes', () => {
    expect(planBytes('é')).toBe(2)
    expect(planBytes('€')).toBe(3)
    expect(planBytes('🙂')).toBe(4)
  })

  it('jsonBytes meet de JSON-vorm, zoals het plan bewaard wordt', () => {
    expect(jsonBytes('a"b')).toBe(JSON.stringify('a"b').length)
    expect(jsonBytes({ a: 'é' })).toBe(new TextEncoder().encode('{"a":"é"}').length)
  })
})
