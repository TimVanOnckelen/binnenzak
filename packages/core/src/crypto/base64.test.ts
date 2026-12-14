import { afterEach, describe, expect, it } from 'vitest'
import { __setNativeBase64ForTests, fromBase64, fromBase64Url, toBase64, toBase64Url } from './base64'

// Spec versleuteling.md §2.1. De helper draait zowel met de native API (waar die bestaat) als
// met de terugval: beide moeten exact hetzelfde aanvaarden en weigeren.
const modes = [
  ['native (indien aanwezig)', true],
  ['terugval atob/btoa', false],
] as const

afterEach(() => __setNativeBase64ForTests(true))

describe.each(modes)('base64: %s', (_, native) => {
  it('heen en terug voor alle lengtes tot 70 bytes, met padding', () => {
    __setNativeBase64ForTests(native)
    for (let n = 0; n <= 70; n++) {
      const bytes = crypto.getRandomValues(new Uint8Array(n))
      const text = toBase64(bytes)
      expect(text.length % 4).toBe(0)
      expect(fromBase64(text)).toEqual(bytes)
    }
  })

  it('bekende vectoren (RFC 4648 §10)', () => {
    __setNativeBase64ForTests(native)
    const enc = (s: string) => toBase64(new TextEncoder().encode(s))
    expect(['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar'].map(enc)).toEqual(['', 'Zg==', 'Zm8=', 'Zm9v', 'Zm9vYg==', 'Zm9vYmE=', 'Zm9vYmFy'])
  })

  it('grote invoer (1 MB) zonder RangeError', () => {
    __setNativeBase64ForTests(native)
    const bytes = new Uint8Array(1_000_000).map((_, i) => i & 0xff)
    expect(fromBase64(toBase64(bytes))).toEqual(bytes)
  })

  it.each([
    ['zonder padding', 'Zg'],
    ['halve padding', 'Zg='],
    ['te veel padding', 'Zg==='],
    ['witruimte', 'Zm9v Zg=='],
    ['regeleinde', 'Zm9v\nZg=='],
    ['base64url-tekens', 'ab-_'],
    ['ongeldig teken', 'Zm9*'],
    ['padding in het midden', 'Zg==Zm9v'],
    ['niet-canonieke restbits', 'Zh=='],
    ['niet-canonieke restbits (2)', 'Zm9='],
    ['geen string', 42],
    ['null', null],
  ])('weigert %s', (_, input) => {
    __setNativeBase64ForTests(native)
    expect(fromBase64(input)).toBeNull()
  })

  it('base64url zonder padding, heen en terug', () => {
    __setNativeBase64ForTests(native)
    for (let n = 0; n <= 40; n++) {
      const bytes = crypto.getRandomValues(new Uint8Array(n))
      const text = toBase64Url(bytes)
      expect(text).toMatch(/^[A-Za-z0-9_-]*$/)
      expect(fromBase64Url(text)).toEqual(bytes)
    }
    expect(toBase64Url(new Uint8Array([0xfb, 0xff]))).toBe('-_8')
    expect(fromBase64Url('a')).toBeNull()
    expect(fromBase64Url('ab+/')).toBeNull()
    expect(fromBase64Url('Zg==')).toBeNull()
  })
})
